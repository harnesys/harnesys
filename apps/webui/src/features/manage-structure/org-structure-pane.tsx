import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BotIcon,
  ClockIcon,
  NetworkIcon,
  PlusIcon,
  TriangleAlertIcon,
  UserIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { type Department, toClientDepartment } from '@/entities/department';
import { updateDepartment } from '@/features/manage-department';
import { orgActorsQuery, orgDepartmentsQuery } from '@/shared/api';
import { useCurrentUserQuery } from '@/shared/api/sessions';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { DetailSheetBody, DetailSheetContent, DetailSheetHeader } from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { Sheet } from '@/shared/ui/sheet';
import { leaderlessDepartments } from './model/structure';
import { departmentActionError } from './model/structure-errors';
import { OrgChart } from './ui/org-chart';
import { UnitFields, UnitFormFooter, useUnitForm } from './ui/unit-editor';
import { UnitSheet } from './ui/unit-sheet';

export function OrgStructurePane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const me = useCurrentUserQuery({ orgId });
  const canManage = me.data?.capabilities.includes('member.manage') ?? false;
  const departments = (departmentsQuery.data?.items ?? []).map(toClientDepartment);
  const actors = actorsQuery.data?.items ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const selected = departments.find((department) => department.id === selectedId) ?? null;
  const leaderless = leaderlessDepartments(departments);
  const agents = actors.filter((actor) => actor.kind === 'agent').length;
  const people = actors.filter((actor) => actor.kind === 'user').length;
  const move = useMutation({
    mutationFn: (input: { departmentId: string; parentId: string | null }) =>
      updateDepartment(queryClient, orgId, input.departmentId, { parentId: input.parentId }),
    onSuccess: () => setMoveError(null),
    onError: (err: unknown) => {
      setMoveError(departmentActionError(err, departments, 'Could not move the unit'));
    },
  });

  if (departmentsQuery.isPending) {
    return <RowListSkeleton rows={5} testId="structure-loading" />;
  }
  if (departmentsQuery.isError) {
    return (
      <SettingsErrorBanner
        message={
          departmentsQuery.error instanceof Error
            ? departmentsQuery.error.message
            : 'Could not load the organization structure'
        }
        onRetry={() => void departmentsQuery.refetch()}
        testId="structure-error"
      />
    );
  }

  const openCreate = () => {
    setSelectedId(null);
    setCreating(true);
  };
  const openUnit = (departmentId: string) => {
    setCreating(false);
    setSelectedId(departmentId);
  };
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-6" data-testid="structure-pane">
      <SettingsPageHead
        title="Structure"
        count={departments.length}
        description={`How the organization is arranged: units, nesting, and who leads each. ${agents} agent${agents === 1 ? '' : 's'} and ${people} ${people === 1 ? 'person' : 'people'} work across these units.`}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void navigate(studioPath.settings(orgId, 'escalations'))}
            >
              <ClockIcon />
              Escalation policies
            </Button>
            {canManage ? (
              <Button type="button" data-testid="structure-create" onClick={openCreate}>
                <PlusIcon />
                Add unit
              </Button>
            ) : null}
          </>
        }
      />

      <StructureSummary
        units={departments.length}
        agents={agents}
        people={people}
        leaderless={leaderless.length}
      />

      {leaderless.length > 0 ? (
        <SettingsWarnBanner
          title={`${leaderless.length} unit${leaderless.length === 1 ? '' : 's'} without an active lead`}
          testId="structure-leaderless"
        >
          {leaderless
            .slice(0, 6)
            .map((department) => department.name)
            .join(', ')}
          {leaderless.length > 6 ? ` and ${leaderless.length - 6} more` : ''}. Accountability and
          escalation need an active person somewhere up the chain.
        </SettingsWarnBanner>
      ) : null}
      {actorsQuery.isError ? (
        <SettingsErrorBanner
          message={
            actorsQuery.error instanceof Error
              ? actorsQuery.error.message
              : 'Could not load the actor directory; lead and member pickers are unavailable'
          }
          onRetry={() => void actorsQuery.refetch()}
          testId="structure-actors-error"
        />
      ) : null}
      {moveError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2"
          data-testid="structure-move-error"
        >
          <p className="min-w-0 text-destructive text-sm">{moveError}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setMoveError(null)}>
            Dismiss
          </Button>
        </div>
      ) : null}

      <OrgChart
        departments={departments}
        selectedId={selectedId}
        canManage={canManage}
        onCreate={openCreate}
        onSelect={openUnit}
        onMove={(departmentId, parentId) => move.mutate({ departmentId, parentId })}
      />

      <Sheet
        open={creating || selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setSelectedId(null);
          }
        }}
      >
        <DetailSheetContent
          className="sm:max-w-xl"
          testId={creating ? 'structure-create-sheet' : 'structure-unit-sheet'}
        >
          {creating ? (
            <>
              <DetailSheetHeader
                icon={
                  <EntityIconTile tone="accent" size="lg">
                    <NetworkIcon />
                  </EntityIconTile>
                }
                title="New unit"
                description="A unit holds members and nests under a parent. Drag it on the chart to reparent later."
              />
              <NewUnitForm
                orgId={orgId}
                departments={departments}
                canManage={canManage}
                onCreated={openUnit}
                onCancel={() => setCreating(false)}
              />
            </>
          ) : null}
          {!creating && selected ? (
            <UnitSheet
              key={selected.id}
              orgId={orgId}
              department={selected}
              departments={departments}
              actors={actors}
              canManage={canManage}
              onDeleted={() => setSelectedId(null)}
            />
          ) : null}
        </DetailSheetContent>
      </Sheet>
    </div>
  );
}

function NewUnitForm({
  orgId,
  departments,
  canManage,
  onCreated,
  onCancel,
}: {
  orgId: string;
  departments: readonly Department[];
  canManage: boolean;
  onCreated: (departmentId: string) => void;
  onCancel: () => void;
}) {
  const form = useUnitForm({
    orgId,
    departments,
    unit: null,
    onCreated,
    onDeleted: () => undefined,
  });
  return (
    <>
      <DetailSheetBody className="px-5 py-4">
        <UnitFields form={form} departments={departments} canManage={canManage} />
      </DetailSheetBody>
      <UnitFormFooter form={form} canManage={canManage} onCancel={onCancel} />
    </>
  );
}

function StructureSummary({
  units,
  agents,
  people,
  leaderless,
}: {
  units: number;
  agents: number;
  people: number;
  leaderless: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="structure-summary">
      <SummaryChip icon={<NetworkIcon />}>
        {units} unit{units === 1 ? '' : 's'}
      </SummaryChip>
      <SummaryChip icon={<BotIcon />}>
        {agents} agent{agents === 1 ? '' : 's'}
      </SummaryChip>
      <SummaryChip icon={<UserIcon />}>
        {people} {people === 1 ? 'person' : 'people'}
      </SummaryChip>
      {leaderless > 0 ? (
        <SummaryChip icon={<TriangleAlertIcon />} tone="warn">
          {leaderless} without a lead
        </SummaryChip>
      ) : null}
    </div>
  );
}

function SummaryChip({
  icon,
  tone = 'neutral',
  children,
}: {
  icon: ReactNode;
  tone?: 'neutral' | 'warn';
  children: ReactNode;
}) {
  return (
    <span
      className={
        tone === 'warn'
          ? 'inline-flex items-center gap-1.5 rounded-full border border-status-warn/30 bg-status-warn/10 px-2.5 py-1 text-status-warn [&_svg]:size-3.5'
          : 'inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-muted-foreground [&_svg]:size-3.5'
      }
    >
      {icon}
      {children}
    </span>
  );
}
