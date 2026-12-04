import type { ActorPublic } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { type Department, departmentKindLabel, toClientDepartment } from '@/entities/department';
import { updateDepartment } from '@/features/manage-department';
import { orgActorsQuery, orgDepartmentsQuery } from '@/shared/api';
import { currentUserQuery } from '@/shared/api/sessions';
import { Button } from '@/shared/ui/button';
import { RowChip, RowHeader } from '@/shared/ui/capability-rows';
import {
  RowListSkeleton,
  SettingsEmpty,
  SettingsErrorBanner,
  SettingsWarnBanner,
} from '@/shared/ui/settings-kit';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { departmentPath, leaderlessDepartments } from './model/structure';
import { departmentActionError } from './model/structure-errors';
import { DepartmentChainPreview } from './ui/department-chain-preview';
import { EscalationPoliciesPane } from './ui/escalation-policies-pane';
import { OrgChart } from './ui/org-chart';
import { UnitEditor } from './ui/unit-editor';
import { UnitLeadership } from './ui/unit-leadership';
import { UnitMembers } from './ui/unit-members';
import { UnitTree } from './ui/unit-tree';

type StructureView = 'units' | 'chart' | 'escalations';

export function OrgStructurePane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const me = useQuery(currentUserQuery());
  const canManage = me.data?.capabilities.includes('member.manage') ?? false;
  const departments = (departmentsQuery.data?.items ?? []).map(toClientDepartment);
  const actors = actorsQuery.data?.items ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<StructureView>('units');
  const [moveError, setMoveError] = useState<string | null>(null);
  const selected = departments.find((department) => department.id === selectedId) ?? null;
  const leaderless = leaderlessDepartments(departments);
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

  const onCreate = () => {
    setCreating(true);
    setSelectedId(null);
  };
  const onSelect = (departmentId: string) => {
    setCreating(false);
    setSelectedId(departmentId);
  };
  const views = {
    chart: <OrgChart departments={departments} />,
    escalations: <EscalationPoliciesPane orgId={orgId} departments={departments} />,
    units: (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)]">
        <div className="flex min-w-0 flex-col gap-2">
          {canManage ? (
            <p className="text-[11px] text-muted-foreground leading-snug">
              Drag a unit onto another to reparent it, or use Parent unit in the editor for a
              precise move.
            </p>
          ) : null}
          <UnitTree
            departments={departments}
            selectedId={selectedId}
            canManage={canManage}
            onSelect={onSelect}
            onMove={(departmentId, parentId) => move.mutate({ departmentId, parentId })}
          />
        </div>
        <StructureDetailColumn
          creating={creating}
          selected={selected}
          orgId={orgId}
          departments={departments}
          actors={actors}
          canManage={canManage}
          onCreated={onSelect}
          onCancelCreate={() => setCreating(false)}
          onDeleted={() => setSelectedId(null)}
        />
      </div>
    ),
  };

  return (
    <div className="flex w-full flex-col gap-4" data-testid="structure-pane">
      <RowHeader label="Structure" count={departments.length}>
        <Tabs
          value={view}
          onValueChange={(next) => {
            if (next === 'chart' || next === 'escalations') {
              setView(next);
            } else {
              setView('units');
            }
          }}
        >
          <TabsList>
            <TabsTrigger value="units" data-testid="structure-view-units">
              Units
            </TabsTrigger>
            <TabsTrigger value="chart" data-testid="structure-view-chart">
              Org chart
            </TabsTrigger>
            <TabsTrigger value="escalations" data-testid="structure-view-escalations">
              Escalations
            </TabsTrigger>
          </TabsList>
        </Tabs>
        {canManage ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="structure-create"
            onClick={onCreate}
          >
            <PlusIcon />
            New unit
          </Button>
        ) : null}
      </RowHeader>

      {leaderless.length > 0 || actorsQuery.isError || moveError ? (
        <StructureBanners
          leaderless={leaderless}
          actorsError={actorsQuery.isError ? actorsQuery.error : null}
          onRetryActors={() => void actorsQuery.refetch()}
          moveError={moveError}
          onDismissMoveError={() => setMoveError(null)}
        />
      ) : null}

      {views[view]}
    </div>
  );
}

function StructureBanners({
  leaderless,
  actorsError,
  onRetryActors,
  moveError,
  onDismissMoveError,
}: {
  leaderless: readonly Department[];
  actorsError: unknown;
  onRetryActors: () => void;
  moveError: string | null;
  onDismissMoveError: () => void;
}) {
  return (
    <>
      {leaderless.length > 0 ? (
        <SettingsWarnBanner
          title={
            leaderless.length === 1
              ? '1 unit has no active lead'
              : `${leaderless.length} units have no active lead`
          }
          testId="structure-leaderless"
        >
          <p>
            {leaderless
              .slice(0, 6)
              .map((department) => department.name)
              .join(', ')}
            {leaderless.length > 6 ? ` and ${leaderless.length - 6} more` : ''}. Set a lead so
            accountability and escalation resolve.
          </p>
        </SettingsWarnBanner>
      ) : null}
      {actorsError ? (
        <SettingsErrorBanner
          message={
            actorsError instanceof Error
              ? actorsError.message
              : 'Could not load the actor directory; lead and member pickers are unavailable'
          }
          onRetry={onRetryActors}
          testId="structure-actors-error"
        />
      ) : null}
      {moveError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2"
          data-testid="structure-move-error"
        >
          <p className="min-w-0 text-destructive text-sm">{moveError}</p>
          <Button type="button" size="sm" variant="outline" onClick={onDismissMoveError}>
            Dismiss
          </Button>
        </div>
      ) : null}
    </>
  );
}

function StructureDetailColumn({
  creating,
  selected,
  orgId,
  departments,
  actors,
  canManage,
  onCreated,
  onCancelCreate,
  onDeleted,
}: {
  creating: boolean;
  selected: Department | null;
  orgId: string;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  canManage: boolean;
  onCreated: (departmentId: string) => void;
  onCancelCreate: () => void;
  onDeleted: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {creating ? (
        <div className="rounded-lg border px-3 py-3">
          <p className="mb-3 font-medium text-sm">New unit</p>
          <UnitEditor
            key="new-unit"
            orgId={orgId}
            departments={departments}
            unit={null}
            canManage={canManage}
            onCreated={onCreated}
            onDeleted={() => undefined}
            onCancel={onCancelCreate}
          />
        </div>
      ) : null}
      {!creating && selected ? (
        <SelectedUnitDetail
          orgId={orgId}
          department={selected}
          departments={departments}
          actors={actors}
          canManage={canManage}
          onDeleted={onDeleted}
        />
      ) : null}
      {!creating && !selected ? (
        <SettingsEmpty
          title="Select a unit"
          description="Choose a unit from the tree to edit its details, members and chain."
          testId="structure-no-selection"
        />
      ) : null}
    </div>
  );
}

function SelectedUnitDetail({
  orgId,
  department,
  departments,
  actors,
  canManage,
  onDeleted,
}: {
  orgId: string;
  department: Department;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  canManage: boolean;
  onDeleted: () => void;
}) {
  const path = departmentPath(departments, department.id);
  return (
    <div className="flex flex-col gap-5" data-testid="structure-unit-detail">
      <div className="flex flex-col gap-1">
        <p className="text-[11px] text-muted-foreground">
          {path.length > 1 ? path.map((unit) => unit.name).join(' / ') : 'Root unit'}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h2 className="truncate font-medium text-base">{department.name}</h2>
          <RowChip tone="neutral">{departmentKindLabel(department.kind)}</RowChip>
        </div>
      </div>
      <section className="flex flex-col gap-2">
        <p className="font-medium text-sm">Leadership</p>
        <UnitLeadership
          orgId={orgId}
          department={department}
          departments={departments}
          actors={actors}
          canManage={canManage}
        />
      </section>
      <section className="flex flex-col gap-2">
        <p className="font-medium text-sm">Unit details</p>
        <UnitEditor
          key={department.id}
          orgId={orgId}
          departments={departments}
          unit={department}
          canManage={canManage}
          onCreated={() => undefined}
          onDeleted={onDeleted}
        />
      </section>
      <section className="flex flex-col gap-2">
        <UnitMembers
          orgId={orgId}
          department={department}
          departments={departments}
          actors={actors}
          canManage={canManage}
        />
      </section>
      <section className="flex flex-col gap-2">
        <DepartmentChainPreview orgId={orgId} departmentId={department.id} />
      </section>
    </div>
  );
}
