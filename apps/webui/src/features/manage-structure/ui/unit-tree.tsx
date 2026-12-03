import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import type { Department } from '@/entities/department';
import { departmentKindLabel, departmentMemberCount } from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import { RowChip } from '@/shared/ui/capability-rows';
import { childrenByParent } from '../model/structure';

export function UnitTree({
  departments,
  selectedId,
  canManage,
  onSelect,
  onMove,
}: {
  departments: readonly Department[];
  selectedId: string | null;
  canManage: boolean;
  onSelect: (departmentId: string) => void;
  onMove: (departmentId: string, parentId: string | null) => void;
}) {
  const children = childrenByParent(departments);
  const roots = children.get(null) ?? [];
  const [draggedId, setDraggedId] = useState<string | null>(null);
  if (roots.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-muted-foreground text-sm">
        No units yet. Create the first division, department, team or squad.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1" data-testid="structure-unit-tree">
      <RootDropZone
        active={draggedId !== null}
        canManage={canManage}
        onDrop={() => {
          if (draggedId) {
            onMove(draggedId, null);
          }
          setDraggedId(null);
        }}
      />
      {roots.map((department) => (
        <UnitTreeRow
          key={department.id}
          department={department}
          childrenMap={children}
          depth={0}
          selectedId={selectedId}
          canManage={canManage}
          draggedId={draggedId}
          onDragStart={setDraggedId}
          onDragEnd={() => setDraggedId(null)}
          onSelect={onSelect}
          onMove={onMove}
        />
      ))}
    </div>
  );
}

function UnitTreeRow({
  department,
  childrenMap,
  depth,
  selectedId,
  canManage,
  draggedId,
  onDragStart,
  onDragEnd,
  onSelect,
  onMove,
}: {
  department: Department;
  childrenMap: Map<string | null, Department[]>;
  depth: number;
  selectedId: string | null;
  canManage: boolean;
  draggedId: string | null;
  onDragStart: (departmentId: string) => void;
  onDragEnd: () => void;
  onSelect: (departmentId: string) => void;
  onMove: (departmentId: string, parentId: string | null) => void;
}) {
  const [dropTarget, setDropTarget] = useState(false);
  const children = childrenMap.get(department.id) ?? [];
  const selected = selectedId === department.id;
  const lead = department.lead;
  return (
    <div>
      <button
        type="button"
        draggable={canManage}
        data-testid={`structure-unit-${department.id}`}
        className={cn(
          'flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors',
          selected ? 'border-border bg-muted/60' : 'hover:bg-muted/40',
          dropTarget && 'border-primary bg-primary/10',
          draggedId === department.id && 'opacity-50',
        )}
        style={{ paddingLeft: 8 + depth * 16 }}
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
          if (!canManage || draggedId === null || draggedId === department.id) {
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDropTarget(true);
        }}
        onDragLeave={() => setDropTarget(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDropTarget(false);
          if (!canManage || draggedId === null || draggedId === department.id) {
            onDragEnd();
            return;
          }
          onMove(draggedId, department.id);
          onDragEnd();
        }}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-sm">{department.name}</span>
            <RowChip tone="neutral">{departmentKindLabel(department.kind)}</RowChip>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            {lead ? (
              <>
                <ActorAvatar actor={lead} size="xs" />
                <span className="truncate">{lead.displayName}</span>
              </>
            ) : (
              <span className="text-status-warn">No lead</span>
            )}
            <span aria-hidden="true">·</span>
            <span className="shrink-0">
              {departmentMemberCount(department)} member
              {departmentMemberCount(department) === 1 ? '' : 's'}
            </span>
          </span>
        </span>
        {children.length > 0 ? (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {children.length}
          </span>
        ) : null}
      </button>
      {children.map((child) => (
        <UnitTreeRow
          key={child.id}
          department={child}
          childrenMap={childrenMap}
          depth={depth + 1}
          selectedId={selectedId}
          canManage={canManage}
          draggedId={draggedId}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onSelect={onSelect}
          onMove={onMove}
        />
      ))}
    </div>
  );
}

function RootDropZone({
  active,
  canManage,
  onDrop,
}: {
  active: boolean;
  canManage: boolean;
  onDrop: () => void;
}) {
  if (!active) {
    return null;
  }
  return (
    <button
      type="button"
      aria-label="Drop here to make a root unit"
      className={cn(
        'rounded-md border border-dashed px-2 py-1.5 text-center text-[11px] text-muted-foreground',
        active && canManage && 'border-primary bg-primary/10 text-primary',
      )}
      onDragOver={(event) => {
        if (!canManage) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (canManage) {
          onDrop();
        }
      }}
    >
      Drop here to make a root unit
    </button>
  );
}
