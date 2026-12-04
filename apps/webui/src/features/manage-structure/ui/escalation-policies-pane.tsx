import type { EscalationEventKind, EscalationPolicyPublic } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronRightIcon, NetworkIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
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
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsFilterCount, SettingsPageBar } from '@/shared/ui/settings-page';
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
  const navigate = useNavigate();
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
  const unconfiguredEvent = ESCALATION_EVENT_OPTIONS.find(
    (event) => !scopePolicies.some((policy) => policy.event === event),
  );
  const addDisabled = policies.isPending || policies.isError || unconfiguredEvent === undefined;
  let addTitle = 'Add a policy for an event without one';
  if (policies.isPending) {
    addTitle = 'Loading policies';
  } else if (policies.isError) {
    addTitle = 'Policies could not be loaded';
  } else if (unconfiguredEvent === undefined) {
    addTitle = 'Every event already has a policy in this scope';
  }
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
    <div className="flex w-full flex-col gap-6" data-testid="escalation-policies-pane">
      <SettingsPageBar
        start={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Select
              value={scope}
              items={scopeItems}
              onValueChange={(value) => selectScope(String(value))}
            >
              <SelectTrigger className="w-full text-foreground sm:w-72" size="sm">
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
            <span className="hidden text-muted-foreground text-xs lg:inline">
              Nearest enabled policy wins.
            </span>
          </div>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void navigate(studioPath.settings(orgId, 'structure'))}
            >
              <NetworkIcon />
              View chart
            </Button>
            {canManage ? (
              <Button
                type="button"
                size="sm"
                data-testid="escalation-policy-add"
                disabled={addDisabled}
                title={addTitle}
                onClick={() => {
                  if (unconfiguredEvent) {
                    setEditing({ event: unconfiguredEvent, policyId: null });
                  }
                }}
              >
                <PlusIcon />
                Add policy
              </Button>
            ) : null}
          </>
        }
      />

      {policies.isPending ? (
        <RowListSkeleton rows={4} testId="escalation-policies-loading" />
      ) : null}
      {policies.isError ? (
        <SettingsErrorBanner
          message={
            policies.error instanceof Error
              ? policies.error.message
              : 'Could not load escalation policies'
          }
          onRetry={() => void policies.refetch()}
          testId="escalation-policies-error"
        />
      ) : null}

      {policies.data ? (
        <div className="flex flex-col gap-2" data-testid="escalation-policy-list">
          <div className="flex items-center gap-2 px-1">
            <p className="font-medium text-sm">Policies</p>
            <SettingsFilterCount value={scopePolicies.length} />
            <span className="flex-1" />
            <span className="text-[11px] text-muted-foreground">
              {scopePolicies.filter((policy) => policy.enabled).length} enabled ·{' '}
              {ESCALATION_EVENT_OPTIONS.length - scopePolicies.length} unconfigured
            </span>
          </div>
          {ESCALATION_EVENT_OPTIONS.map((event) => {
            const policy = scopePolicies.find((item) => item.event === event) ?? null;
            const expanded = editing?.event === event;
            return (
              <PolicyCard
                key={event}
                event={event}
                policy={policy}
                expanded={expanded}
                unitScope={departmentId !== null}
                canManage={canManage}
                onToggle={() => {
                  setEditing(expanded ? null : { event, policyId: policy?.id ?? null });
                }}
                onAdd={() => setEditing({ event, policyId: null })}
                editor={
                  expanded ? (
                    <EscalationPolicyEditor
                      key={`${scope}:${editing?.policyId ?? 'new'}:${event}`}
                      orgId={orgId}
                      departments={departments}
                      actors={actors.data?.items ?? []}
                      actorsError={actors.isError ? actors.error : null}
                      policy={editorPolicy}
                      event={editorPolicy?.event ?? event}
                      departmentId={departmentId}
                      canManage={canManage}
                      onSaved={(saved) => setEditing({ event: saved.event, policyId: saved.id })}
                      onCancel={() => setEditing(null)}
                      onDeleted={() => setEditing(null)}
                    />
                  ) : null
                }
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function PolicyCard({
  event,
  policy,
  expanded,
  unitScope,
  canManage,
  onToggle,
  onAdd,
  editor,
}: {
  event: EscalationEventKind;
  policy: EscalationPolicyPublic | null;
  expanded: boolean;
  unitScope: boolean;
  canManage: boolean;
  onToggle: () => void;
  onAdd: () => void;
  editor: ReactNode;
}) {
  return (
    <section
      className="overflow-hidden rounded-lg border"
      data-testid={`escalation-policy-row-${event}`}
    >
      <div className="flex min-w-0 items-center gap-2 px-3 py-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="truncate font-medium text-sm">{escalationEventLabel(event)}</span>
              {policy ? (
                <>
                  <RowChip tone={policy.enabled ? 'ok' : 'neutral'}>
                    {policy.enabled ? 'Enabled' : 'Paused'}
                  </RowChip>
                  <RowChip tone="neutral">
                    {policy.steps.length} step{policy.steps.length === 1 ? '' : 's'}
                  </RowChip>
                </>
              ) : (
                <RowChip tone="neutral">No policy</RowChip>
              )}
            </span>
            <span className="truncate text-[11px] text-muted-foreground">
              {policy ? policySummary(policy) : emptySummary(unitScope)}
            </span>
          </span>
          <ChevronRightIcon
            className={
              expanded
                ? 'size-4 shrink-0 rotate-90 text-muted-foreground transition-transform'
                : 'size-4 shrink-0 text-muted-foreground transition-transform'
            }
          />
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <PolicySideAction
            policy={policy}
            expanded={expanded}
            canManage={canManage}
            onToggle={onToggle}
            onAdd={onAdd}
          />
        </div>
      </div>
      {expanded ? (
        <div className="border-t bg-muted/10 px-3 py-3" data-testid="escalation-policy-editor-wrap">
          {editor}
        </div>
      ) : null}
    </section>
  );
}

function PolicySideAction({
  policy,
  expanded,
  canManage,
  onToggle,
  onAdd,
}: {
  policy: EscalationPolicyPublic | null;
  expanded: boolean;
  canManage: boolean;
  onToggle: () => void;
  onAdd: () => void;
}) {
  if (expanded) {
    return (
      <Button type="button" variant="ghost" size="xs" onClick={onToggle}>
        Close
      </Button>
    );
  }
  if (canManage && policy) {
    return (
      <Button type="button" variant="outline" size="xs" onClick={onToggle}>
        Edit
      </Button>
    );
  }
  if (canManage) {
    return (
      <Button type="button" variant="outline" size="xs" onClick={onAdd}>
        <PlusIcon />
        Add
      </Button>
    );
  }
  if (policy) {
    return (
      <Button type="button" variant="ghost" size="xs" onClick={onToggle}>
        View
      </Button>
    );
  }
  return null;
}

function policySummary(policy: EscalationPolicyPublic): string {
  if (policy.steps.length === 0) {
    return 'No steps configured.';
  }
  return policy.steps
    .map(
      (step) =>
        `${formatEscalationOffset(step.afterMinutes)}: ${escalationStepActionLabel(step)} ${escalationTargetKindLabel(step.target.kind).toLowerCase()}`,
    )
    .join(' · ');
}

function emptySummary(unitScope: boolean): string {
  return unitScope
    ? 'No policy at this unit; the nearest ancestor unit or org policy applies until one is added.'
    : 'No org policy for this event; unit policies can still apply.';
}
