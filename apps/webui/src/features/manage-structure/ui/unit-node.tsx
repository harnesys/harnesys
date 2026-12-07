import type { ActorRef, DepartmentMemberPublic, DepartmentMemberRole } from '@harnesys/contracts';
import { NetworkIcon } from 'lucide-react';
import { useState } from 'react';
import { ActorAvatar, ActorStatusBadge } from '@/entities/actor';
import type { Department } from '@/entities/department';
import {
  departmentKindLabel,
  departmentMemberCount,
  departmentMemberRoleLabel,
} from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import { RowChip } from '@/shared/ui/capability-rows';

const MEMBER_ROLE_ORDER: Record<DepartmentMemberRole, number> = {
  lead: 0,
  deputy: 1,
  member: 2,
};

const MEMBER_ROLE_TONE: Record<DepartmentMemberRole, 'accent' | 'info' | 'neutral'> = {
  lead: 'accent',
  deputy: 'info',
  member: 'neutral',
};

function orderedMembers(members: readonly DepartmentMemberPublic[]): DepartmentMemberPublic[] {
  return [...members].sort(
    (left, right) =>
      MEMBER_ROLE_ORDER[left.role] - MEMBER_ROLE_ORDER[right.role] ||
      left.joinedAt.localeCompare(right.joinedAt),
  );
}

export function UnitNode({
  department,
  departments,
  childCount,
  selected,
  canManage,
  dragged,
  dropBlocked,
  dimmed,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  department: Department;
  departments: readonly Department[];
  childCount: number;
  selected: boolean;
  canManage: boolean;
  dragged: boolean;
  dropBlocked: boolean;
  dimmed: boolean;
  onSelect: (departmentId: string) => void;
  onMove: (departmentId: string, parentId: string | null) => void;
  onDragStart: (departmentId: string) => void;
  onDragEnd: () => void;
}) {
  const [dropTarget, setDropTarget] = useState(false);
  const lead: ActorRef | null = department.lead;
  return (
    <button
      type="button"
      draggable={canManage}
      data-testid={`structure-unit-${department.id}`}
      className={cn(
        'flex w-64 flex-col gap-2.5 rounded-xl border bg-card p-3 text-left shadow-xs transition-all hover:border-foreground/25 hover:shadow-sm',
        selected && 'border-primary ring-2 ring-primary/20',
        dropTarget && 'border-primary bg-primary/5 ring-2 ring-primary/20',
        dragged && 'opacity-50',
        dimmed && 'opacity-35',
      )}
      onClick={() => onSelect(department.id)}
      onDragStart={(event) => {
        if (!canManage) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', department.id);
        onDragStart(department.id);
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        if (!canManage || dragged || dropBlocked) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setDropTarget(false);
        if (dropBlocked || dragged) {
          onDragEnd();
          return;
        }
        const sourceId = event.dataTransfer.getData('text/plain');
        const source = departments.find((item) => item.id === sourceId);
        if (source && source.id !== department.id) {
          onMove(source.id, department.id);
        }
        onDragEnd();
      }}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        {lead ? (
          <ActorAvatar actor={lead} size="md" />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-status-warn/30 bg-status-warn/10 text-status-warn">
            <NetworkIcon className="size-3.5" />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium text-sm">{department.name}</span>
          <span className="text-[11px] text-muted-foreground uppercase tracking-wide">
            {departmentKindLabel(department.kind)}
          </span>
        </div>
      </div>
      {!lead ? (
        <span className="rounded-md bg-status-warn/10 px-2 py-1 text-status-warn text-xs">
          No lead assigned
        </span>
      ) : null}
      <div className="flex flex-col gap-1">
        {department.members.length === 0 ? (
          <span className="rounded-md bg-muted/40 px-2 py-1.5 text-muted-foreground text-xs">
            No members yet
          </span>
        ) : (
          orderedMembers(department.members).map((member) => (
            <span
              key={member.actor.id}
              className="flex min-w-0 items-center gap-2 rounded-md bg-muted/40 px-1.5 py-1"
              data-testid={`structure-unit-member-${department.id}-${member.actor.id}`}
            >
              <ActorAvatar
                actor={member.actor}
                size="md"
                className={member.actor.status === 'active' ? undefined : 'opacity-50'}
              />
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-xs',
                  member.actor.status !== 'active' && 'text-muted-foreground',
                )}
              >
                {member.actor.displayName}
              </span>
              {member.actor.status !== 'active' ? (
                <ActorStatusBadge status={member.actor.status} />
              ) : null}
              <RowChip tone={MEMBER_ROLE_TONE[member.role]}>
                {departmentMemberRoleLabel(member.role)}
              </RowChip>
            </span>
          ))
        )}
      </div>
      <div className="flex min-w-0 items-center gap-3 text-[11px] text-muted-foreground">
        <span>
          {departmentMemberCount(department)} member
          {departmentMemberCount(department) === 1 ? '' : 's'}
        </span>
        {childCount > 0 ? (
          <span>
            {childCount} unit{childCount === 1 ? '' : 's'}
          </span>
        ) : null}
      </div>
    </button>
  );
}
