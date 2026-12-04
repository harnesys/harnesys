import type { ActorPublic } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClockIcon, NetworkIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ActorAvatar } from '@/entities/actor';
import { type Department, departmentKindLabel, toClientDepartment } from '@/entities/department';
import { updateDepartment } from '@/features/manage-department';
import { orgActorsQuery, orgDepartmentsQuery } from '@/shared/api';
import { currentUserQuery } from '@/shared/api/sessions';
import { studioPath } from '@/shared/config/routes';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  DetailSection,
  DetailSheetBody,
  DetailSheetContent,
  DetailSheetHeader,
} from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { RowListSkeleton, SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { SettingsPageBar } from '@/shared/ui/settings-page';
import { Sheet } from '@/shared/ui/sheet';
import { departmentPath, leaderlessDepartments } from './model/structure';
import { departmentActionError } from './model/structure-errors';
import { DepartmentChainPreview } from './ui/department-chain-preview';
import { OrgChart } from './ui/org-chart';
import { UnitEditor } from './ui/unit-editor';
import { UnitLeadership } from './ui/unit-leadership';
import { UnitMembers } from './ui/unit-members';

export function OrgStructurePane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const departmentsQuery = useQuery(orgDepartmentsQuery(orgId));
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const me = useQuery(currentUserQuery());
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
    <div className="flex w-full flex-col gap-6" data-testid="structure-pane">
      <SettingsPageBar
        start={
          <>
            Units {departments.length} · Agents {agents} · People {people}
          </>
        }
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void navigate(studioPath.settings(orgId, 'escalations'))}
            >
              <ClockIcon />
              Escalation policies
            </Button>
            {canManage ? (
              <Button type="button" size="sm" data-testid="structure-create" onClick={openCreate}>
                <PlusIcon />
                Add unit
              </Button>
            ) : null}
          </>
        }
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
              <DetailSheetBody className="px-5 py-4">
                <UnitEditor
                  key="new-unit"
                  orgId={orgId}
                  departments={departments}
                  unit={null}
                  canManage={canManage}
                  onCreated={openUnit}
                  onDeleted={() => undefined}
                  onCancel={() => setCreating(false)}
                />
              </DetailSheetBody>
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
              onClose={() => setSelectedId(null)}
              onDeleted={() => setSelectedId(null)}
            />
          ) : null}
        </DetailSheetContent>
      </Sheet>
    </div>
  );
}

function UnitSheet({
  orgId,
  department,
  departments,
  actors,
  canManage,
  onClose,
  onDeleted,
}: {
  orgId: string;
  department: Department;
  departments: readonly Department[];
  actors: readonly ActorPublic[];
  canManage: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const path = departmentPath(departments, department.id);
  const pathLabel = path.length > 1 ? path.map((unit) => unit.name).join(' / ') : 'Root unit';
  const childCount = departments.filter((unit) => unit.parentId === department.id).length;
  return (
    <>
      <DetailSheetHeader
        icon={
          department.lead ? (
            <ActorAvatar actor={department.lead} size="lg" />
          ) : (
            <EntityIconTile tone="accent" size="lg">
              <NetworkIcon />
            </EntityIconTile>
          )
        }
        title={department.name}
        badges={
          <>
            <RowChip tone="neutral">{departmentKindLabel(department.kind)}</RowChip>
            {department.lead ? null : <RowChip tone="warn">No lead</RowChip>}
          </>
        }
        description={
          <>
            <span className="truncate font-mono text-[11px]">{pathLabel}</span>
            <span>·</span>
            <span>
              {department.members.length} member{department.members.length === 1 ? '' : 's'}
            </span>
            {childCount > 0 ? (
              <>
                <span>·</span>
                <span>
                  {childCount} child unit{childCount === 1 ? '' : 's'}
                </span>
              </>
            ) : null}
          </>
        }
      />
      <DetailSheetBody>
        <DetailSection title="Leadership">
          <UnitLeadership
            orgId={orgId}
            department={department}
            actors={actors}
            departments={departments}
            canManage={canManage}
          />
        </DetailSection>
        <DetailSection title="Unit details">
          <UnitEditor
            key={department.id}
            orgId={orgId}
            departments={departments}
            unit={department}
            canManage={canManage}
            onCreated={() => undefined}
            onDeleted={onDeleted}
            onCancel={onClose}
          />
        </DetailSection>
        <div className="border-border/40 border-b px-5 py-4">
          <UnitMembers
            orgId={orgId}
            department={department}
            departments={departments}
            actors={actors}
            canManage={canManage}
          />
        </div>
        <div className="px-5 py-4">
          <DepartmentChainPreview orgId={orgId} departmentId={department.id} />
        </div>
      </DetailSheetBody>
    </>
  );
}
