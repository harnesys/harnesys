import type { ActorPublic } from '@harnesys/contracts';
import { NetworkIcon } from 'lucide-react';
import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import { type Department, departmentKindLabel } from '@/entities/department';
import { RowChip } from '@/shared/ui/capability-rows';
import { DetailSection, DetailSheetBody, DetailSheetHeader } from '@/shared/ui/detail-sheet';
import { EntityIconTile } from '@/shared/ui/entity-card';
import { SettingsFilterCount } from '@/shared/ui/settings-page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { departmentPath } from '../model/structure';
import { DepartmentChainPreview } from './department-chain-preview';
import { UnitFields, UnitFormFooter, useUnitForm } from './unit-editor';
import { UnitLeadership } from './unit-leadership';
import { UnitMembers } from './unit-members';

type UnitTab = 'overview' | 'members' | 'chain';

export function UnitSheet({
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
  const [tab, setTab] = useState<UnitTab>('overview');
  const form = useUnitForm({
    orgId,
    departments,
    unit: department,
    onCreated: () => undefined,
    onDeleted,
  });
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
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === 'overview' || next === 'members' || next === 'chain') {
            setTab(next);
          }
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="border-b px-5">
          <TabsList variant="line" className="h-9 w-full justify-start gap-4">
            <TabsTrigger value="overview" className="flex-none px-0">
              Overview
            </TabsTrigger>
            <TabsTrigger value="members" className="flex-none px-0">
              Members
              <SettingsFilterCount value={department.members.length} />
            </TabsTrigger>
            <TabsTrigger value="chain" className="flex-none px-0">
              Accountability
            </TabsTrigger>
          </TabsList>
        </div>
        <DetailSheetBody>
          <TabsContent value="overview" className="flex flex-col">
            <DetailSection title="Leadership">
              <UnitLeadership
                orgId={orgId}
                department={department}
                actors={actors}
                departments={departments}
                canManage={canManage}
              />
            </DetailSection>
            <DetailSection title="Details" className="border-b-0">
              <UnitFields form={form} departments={departments} canManage={canManage} />
            </DetailSection>
          </TabsContent>
          <TabsContent value="members" className="px-5 py-4">
            <UnitMembers
              orgId={orgId}
              department={department}
              departments={departments}
              actors={actors}
              canManage={canManage}
            />
          </TabsContent>
          <TabsContent value="chain" className="px-5 py-4">
            <DepartmentChainPreview orgId={orgId} departmentId={department.id} />
          </TabsContent>
        </DetailSheetBody>
      </Tabs>
      <UnitFormFooter form={form} canManage={canManage} />
    </>
  );
}
