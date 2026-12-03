import type { EscalationEventKind, EscalationPolicyPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import type { Department } from '@/entities/department';
import {
  ESCALATION_EVENT_OPTIONS,
  escalationEventLabel,
  escalationPoliciesQuery,
  escalationStepActionLabel,
  escalationTargetKindLabel,
  formatEscalationOffset,
} from '@/entities/escalation';
import { orgActorsQuery } from '@/shared/api/actors';
import { currentUserQuery } from '@/shared/api/sessions';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { RowChip, RowHeader } from '@/shared/ui/capability-rows';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { unitLabel } from '../model/structure';
import { EscalationPolicyEditor } from './escalation-policy-editor';

interface EditorTarget {
  event: EscalationEventKind;
  policyId: string | null;
}

export function EscalationPoliciesPane({
  orgId,
  departments,
}: {
  orgId: string;
  departments: readonly Department[];
}) {
  const me = useQuery(currentUserQuery());
  const canRead = me.data?.capabilities.includes('desk.read') ?? false;
  const canManage = me.data?.capabilities.includes('org.update') ?? false;
  const policies = useQuery({ ...escalationPoliciesQuery(orgId), enabled: canRead });
  const actors = useQuery({ ...orgActorsQuery(orgId), enabled: canRead });
  const [scope, setScope] = useState<string>('org');
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const departmentId = scope === 'org' ? null : scope;
  const scopePolicies = (policies.data?.items ?? []).filter(
    (policy) => policy.departmentId === departmentId,
  );
  const editorPolicy =
    editing === null || editing.policyId === null
      ? null
      : (scopePolicies.find((policy) => policy.id === editing.policyId) ?? null);
  const scopeItems = {
    org: 'Organization',
    ...Object.fromEntries(
      departments.map((department) => [department.id, unitLabel(departments, department.id)]),
    ),
  };

  const selectScope = (next: string) => {
    setScope(next);
    setEditing(null);
  };

  if (me.isPending) {
    return <RowListSkeleton rows={4} testId="escalation-policies-loading" />;
  }
  if (me.isError) {
    return (
      <SettingsErrorBanner
        message={me.error instanceof Error ? me.error.message : 'Could not load your capabilities'}
        onRetry={() => void me.refetch()}
        testId="escalation-policies-capabilities-error"
      />
    );
  }
  if (!canRead) {
    return (
      <SettingsEmpty
        title="Escalation policies need desk access"
        description="Your role cannot read desk data. Ask an owner for the desk.read capability."
        testId="escalation-policies-forbidden"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="escalation-policies-pane">
      <RowHeader
        label="Escalation policies"
        count={scopePolicies.length}
        description="The nearest enabled unit policy wins over the org policy for the same event. A paused unit policy falls back to its nearest enabled ancestor or the org policy."
      />
      <div className="flex flex-col gap-1.5">
        <span className="font-medium text-xs">Scope</span>
        <Select
          value={scope}
          items={scopeItems}
          onValueChange={(value) => selectScope(String(value))}
        >
          <SelectTrigger className="w-full sm:w-80" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="org">Organization</SelectItem>
            {departments.map((department) => (
              <SelectItem key={department.id} value={department.id}>
                {unitLabel(departments, department.id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground leading-snug">
          {departmentId
            ? 'Unit policies cover this unit and its child units until a nearer unit policy wins.'
            : 'Org policies apply where no unit policy covers the event.'}
        </p>
      </div>
      {policies.data ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
          <div className="flex min-w-0 flex-col gap-2">
            {ESCALATION_EVENT_OPTIONS.map((event) => {
              const policy = scopePolicies.find((item) => item.event === event) ?? null;
              return (
                <PolicyRow
                  key={event}
                  event={event}
                  policy={policy}
                  unitScope={departmentId !== null}
                  canManage={canManage}
                  onAdd={() => setEditing({ event, policyId: null })}
                  onEdit={(target) => setEditing({ event, policyId: target.id })}
                />
              );
            })}
          </div>
          <div className="min-w-0">
            {editing ? (
              <div className="rounded-lg border px-3 py-3">
                <EscalationPolicyEditor
                  key={`${scope}:${editing.policyId ?? 'new'}:${editing.event}`}
                  orgId={orgId}
                  departments={departments}
                  actors={actors.data?.items ?? []}
                  actorsError={actors.isError ? actors.error : null}
                  policy={editorPolicy}
                  event={editorPolicy?.event ?? editing.event}
                  departmentId={departmentId}
                  canManage={canManage}
                  onSaved={(saved) => setEditing({ event: saved.event, policyId: saved.id })}
                  onCancel={() => setEditing(null)}
                  onDeleted={() => setEditing(null)}
                />
              </div>
            ) : (
              <SettingsEmpty
                title="Select a policy"
                description="Edit an existing policy or add one for an event. Changes preview against the current structure."
                testId="escalation-policy-no-selection"
              />
            )}
          </div>
        </div>
      ) : (
        <PoliciesLoadState
          isPending={policies.isPending}
          error={policies.isError ? policies.error : null}
          onRetry={() => void policies.refetch()}
        />
      )}
    </div>
  );
}

function PoliciesLoadState({
  isPending,
  error,
  onRetry,
}: {
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (isPending) {
    return <RowListSkeleton rows={4} testId="escalation-policies-loading" />;
  }
  if (error) {
    return (
      <SettingsErrorBanner
        message={error instanceof Error ? error.message : 'Could not load escalation policies'}
        onRetry={onRetry}
        testId="escalation-policies-error"
      />
    );
  }
  return null;
}

function PolicyRow({
  event,
  policy,
  unitScope,
  canManage,
  onAdd,
  onEdit,
}: {
  event: EscalationEventKind;
  policy: EscalationPolicyPublic | null;
  unitScope: boolean;
  canManage: boolean;
  onAdd: () => void;
  onEdit: (policy: EscalationPolicyPublic) => void;
}) {
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-border/60 px-3 py-2.5"
      data-testid={`escalation-policy-row-${event}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium text-sm">
          {escalationEventLabel(event)}
        </span>
        {policy ? (
          <>
            <RowChip tone={policy.enabled ? 'ok' : 'neutral'}>
              {policy.enabled ? 'Enabled' : 'Paused'}
            </RowChip>
            <span className="text-muted-foreground text-xs">
              {policy.steps.length} {policy.steps.length === 1 ? 'step' : 'steps'}
            </span>
          </>
        ) : (
          <RowChip tone="neutral">No policy</RowChip>
        )}
        {canManage && policy ? (
          <Button type="button" variant="outline" size="xs" onClick={() => onEdit(policy)}>
            Edit
          </Button>
        ) : null}
        {canManage && policy === null ? (
          <Button type="button" variant="outline" size="xs" onClick={onAdd}>
            <PlusIcon />
            Add
          </Button>
        ) : null}
        {canManage === false && policy !== null ? (
          <Button type="button" variant="ghost" size="xs" onClick={() => onEdit(policy)}>
            View
          </Button>
        ) : null}
      </div>
      {policy ? (
        <>
          <p className="text-[11px] text-muted-foreground leading-snug">
            {policy.name} · effective {relativeTimeText(policy.effectiveFrom)}
          </p>
          <ol className="flex flex-col gap-1">
            {policy.steps.map((step) => (
              <li key={step.id} className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                <span className="font-mono text-[10px] text-muted-foreground">
                  {step.position + 1}
                </span>
                <span className="text-muted-foreground">
                  {formatEscalationOffset(step.afterMinutes)}
                </span>
                <span>{escalationStepActionLabel(step)}</span>
                <span className="text-muted-foreground">→</span>
                <span>{escalationTargetKindLabel(step.target.kind)}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground leading-snug">
          {unitScope
            ? 'No policy at this unit. The nearest ancestor unit policy or the org policy applies until one is added.'
            : 'No org policy for this event. Unit policies can still apply; issues without an owning unit have no fallback.'}
        </p>
      )}
    </div>
  );
}
