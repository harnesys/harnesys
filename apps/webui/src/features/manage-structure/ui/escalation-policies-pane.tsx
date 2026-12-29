import type { EscalationEventKind } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { InfoIcon, NetworkIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Department } from '@/entities/department';
import { ESCALATION_EVENT_OPTIONS, escalationPoliciesQuery } from '@/entities/escalation';
import { orgActorsQuery } from '@/shared/api/actors';
import { useCurrentUserQuery } from '@/shared/api/sessions';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { EntityCardGrid } from '@/shared/ui/entity-card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { RowListSkeleton, SettingsEmpty, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsFilterCount, SettingsPageHead } from '@/shared/ui/settings-page';
import { inheritedPolicy } from '../model/escalation-scope';
import { descendantIds, unitLabel } from '../model/structure';
import { PolicyCard } from './escalation-policy-card';
import { EscalationPolicySheet, type EscalationPolicyTarget } from './escalation-policy-sheet';

export function EscalationPoliciesPane({
  orgId,
  departments,
}: {
  orgId: string;
  departments: readonly Department[];
}) {
  const navigate = useNavigate();
  const me = useCurrentUserQuery({ orgId });
  const canRead = me.data?.capabilities.includes('desk.read') ?? false;
  const canManage = me.data?.capabilities.includes('org.update') ?? false;
  const policies = useQuery({ ...escalationPoliciesQuery(orgId), enabled: canRead });
  const actors = useQuery({ ...orgActorsQuery(orgId), enabled: canRead });
  const [scope, setScope] = useState<string>('org');
  const [target, setTarget] = useState<EscalationPolicyTarget | null>(null);
  const departmentId = scope === 'org' ? null : scope;
  const scopePolicies = (policies.data?.items ?? []).filter(
    (policy) => policy.departmentId === departmentId,
  );
  const sheetPolicy =
    target === null || target.policyId === null
      ? null
      : (scopePolicies.find((policy) => policy.id === target.policyId) ?? null);
  const scopeItems = {
    org: 'Organization',
    ...Object.fromEntries(
      departments.map((department) => [department.id, unitLabel(departments, department.id)]),
    ),
  };
  const inheritedCount = ESCALATION_EVENT_OPTIONS.filter(
    (event) =>
      !scopePolicies.some((policy) => policy.event === event) &&
      inheritedPolicy(policies.data?.items ?? [], departments, departmentId, event) !== null,
  ).length;
  const unconfiguredEvent = ESCALATION_EVENT_OPTIONS.find(
    (event) => !scopePolicies.some((policy) => policy.event === event),
  );
  const addDisabled = policies.isPending || policies.isError || unconfiguredEvent === undefined;
  const addTitle = addPolicyTitle(policies.isPending, policies.isError, unconfiguredEvent);
  const selectScope = (next: string) => {
    setScope(next);
    setTarget(null);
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
      <SettingsPageHead
        title="Escalation policies"
        description="Decide who is notified, and when, if an event goes unanswered. Policies are set for the whole organization or per unit; the nearest enabled policy wins."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void navigate(studioPath.settings(orgId, 'structure'))}
            >
              <NetworkIcon />
              View chart
            </Button>
            {canManage ? (
              <Button
                type="button"
                data-testid="escalation-policy-add"
                disabled={addDisabled}
                title={addTitle}
                onClick={() => {
                  if (unconfiguredEvent) {
                    setTarget({ event: unconfiguredEvent, policyId: null });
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
      <ScopeBar
        scope={scope}
        scopeItems={scopeItems}
        departments={departments}
        departmentId={departmentId}
        onSelect={selectScope}
      />
      <p className="-mt-2 flex items-start gap-2 text-muted-foreground text-xs leading-5">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
        <span>
          The closest enabled policy wins. A unit without its own policy falls back to its parent
          unit, then to the organization. Steps run in order while the event stays unresolved.
        </span>
      </p>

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
        <div className="flex flex-col gap-3" data-testid="escalation-policy-list">
          <div className="flex items-center gap-2 px-1">
            <p className="font-medium text-sm">Events</p>
            <SettingsFilterCount value={ESCALATION_EVENT_OPTIONS.length} />
            <span className="flex-1" />
            <span className="text-[11px] text-muted-foreground">
              {scopePolicies.filter((policy) => policy.enabled).length} enabled
              {inheritedCount > 0 ? ` · ${inheritedCount} inherited` : ''} ·{' '}
              {ESCALATION_EVENT_OPTIONS.length - scopePolicies.length - inheritedCount} not
              configured
            </span>
          </div>
          <EntityCardGrid className="lg:grid-cols-3">
            {ESCALATION_EVENT_OPTIONS.map((event) => {
              const policy = scopePolicies.find((item) => item.event === event) ?? null;
              return (
                <PolicyCard
                  key={event}
                  event={event}
                  policy={policy}
                  inherited={
                    policy
                      ? null
                      : inheritedPolicy(policies.data.items, departments, departmentId, event)
                  }
                  canManage={canManage}
                  departments={departments}
                  actors={actors.data?.items ?? []}
                  onOpen={() => setTarget({ event, policyId: policy?.id ?? null })}
                />
              );
            })}
          </EntityCardGrid>
        </div>
      ) : null}

      <EscalationPolicySheet
        orgId={orgId}
        departments={departments}
        actors={actors.data?.items ?? []}
        actorsError={actors.isError ? actors.error : null}
        target={target}
        policy={sheetPolicy}
        departmentId={departmentId}
        canManage={canManage}
        onClose={() => setTarget(null)}
        onSaved={(saved) => setTarget({ event: saved.event, policyId: saved.id })}
        onDeleted={() => setTarget(null)}
      />
    </div>
  );
}

function addPolicyTitle(
  pending: boolean,
  failed: boolean,
  unconfigured: EscalationEventKind | undefined,
): string {
  if (pending) {
    return 'Loading policies';
  }
  if (failed) {
    return 'Policies could not be loaded';
  }
  return unconfigured === undefined
    ? 'Every event already has a policy in this scope'
    : 'Add a policy for an event without one';
}

function ScopeBar({
  scope,
  scopeItems,
  departments,
  departmentId,
  onSelect,
}: {
  scope: string;
  scopeItems: Record<string, string>;
  departments: readonly Department[];
  departmentId: string | null;
  onSelect: (next: string) => void;
}) {
  const childUnits = departmentId === null ? 0 : descendantIds(departments, departmentId).size;
  return (
    <section
      className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card px-4 py-3"
      data-testid="escalation-scope-bar"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-[11px] text-muted-foreground uppercase tracking-wide">
          Applying to
        </span>
        <Select value={scope} items={scopeItems} onValueChange={(value) => onSelect(String(value))}>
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
      </div>
      <span className="ml-auto flex flex-wrap items-center gap-2">
        <RowChip tone="neutral">
          <NetworkIcon className="size-3" />
          {departmentId === null
            ? `Covers all ${departments.length} units`
            : `Covers ${childUnits} child unit${childUnits === 1 ? '' : 's'}`}
        </RowChip>
      </span>
    </section>
  );
}
