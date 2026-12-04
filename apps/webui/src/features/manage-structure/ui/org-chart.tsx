import type { ActorRef } from '@harnesys/contracts';
import { MinusIcon, NetworkIcon, PlusIcon, RotateCcwIcon } from 'lucide-react';
import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import type { Department } from '@/entities/department';
import { departmentKindLabel, departmentMemberCount } from '@/entities/department';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsEmpty } from '@/shared/ui/settings-kit';
import { SettingsSearch } from '@/shared/ui/settings-page';
import { childrenByParent, descendantIds } from '../model/structure';

export function OrgChart({
  departments,
  selectedId,
  canManage,
  onCreate,
  onSelect,
  onMove,
}: {
  departments: readonly Department[];
  selectedId: string | null;
  canManage: boolean;
  onCreate?: () => void;
  onSelect: (departmentId: string) => void;
  onMove: (departmentId: string, parentId: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [scale, setScale] = useState(1);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const children = childrenByParent(departments);
  const roots = children.get(null) ?? [];
  const needle = query.trim().toLowerCase();
  const matchingIds = new Set(
    needle.length === 0
      ? departments.map((department) => department.id)
      : departments
          .filter((department) => department.name.toLowerCase().includes(needle))
          .map((department) => department.id),
  );
  const blockedIds = draggedId ? descendantIds(departments, draggedId) : new Set<string>();

  const dropRoot = () => {
    if (draggedId) {
      onMove(draggedId, null);
    }
    setDraggedId(null);
  };

  return (
    <section
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border"
      data-testid="structure-org-chart"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b bg-muted/20 px-3 py-2">
        <SettingsSearch
          value={query}
          onValueChange={setQuery}
          placeholder="Find a unit"
          ariaLabel="Find a unit"
          className="sm:w-56"
        />
        <span className="hidden text-[11px] text-muted-foreground lg:inline">
          Drag a unit onto another to reparent
        </span>
        <span className="flex-1" />
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom out"
            disabled={scale <= 0.7}
            onClick={() => setScale((current) => Math.max(0.7, current - 0.1))}
          >
            <MinusIcon />
          </Button>
          <span className="w-10 text-center font-mono text-[10px] text-muted-foreground">
            {Math.round(scale * 100)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Zoom in"
            disabled={scale >= 1.3}
            onClick={() => setScale((current) => Math.min(1.3, current + 0.1))}
          >
            <PlusIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Reset zoom"
            onClick={() => setScale(1)}
          >
            <RotateCcwIcon />
          </Button>
        </div>
      </div>

      <section
        aria-label="Organization chart"
        className="min-h-[22rem] overflow-auto bg-muted/10 p-6"
        onDragOver={(event) => {
          if (canManage && draggedId) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          if (canManage) {
            dropRoot();
          }
        }}
      >
        {roots.length === 0 ? (
          <SettingsEmpty
            title="No units yet"
            description="Create the first division, department, team, or squad."
            action={
              canManage && onCreate ? (
                <Button type="button" size="sm" onClick={onCreate}>
                  <PlusIcon />
                  Add unit
                </Button>
              ) : null
            }
          />
        ) : (
          <div
            className="min-w-max"
            style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          >
            <div className="flex items-start gap-8">
              {roots.map((department) => (
                <ChartBranch
                  key={department.id}
                  department={department}
                  childrenMap={children}
                  departments={departments}
                  selectedId={selectedId}
                  canManage={canManage}
                  draggedId={draggedId}
                  blockedIds={blockedIds}
                  matchingIds={matchingIds}
                  filtering={needle.length > 0}
                  onSelect={onSelect}
                  onMove={onMove}
                  onDragStart={setDraggedId}
                  onDragEnd={() => setDraggedId(null)}
                />
              ))}
            </div>
          </div>
        )}
      </section>
    </section>
  );
}

function ChartBranch({
  department,
  childrenMap,
  departments,
  selectedId,
  canManage,
  draggedId,
  blockedIds,
  matchingIds,
  filtering,
  onSelect,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  department: Department;
  childrenMap: Map<string | null, Department[]>;
  departments: readonly Department[];
  selectedId: string | null;
  canManage: boolean;
  draggedId: string | null;
  blockedIds: Set<string>;
  matchingIds: Set<string>;
  filtering: boolean;
  onSelect: (departmentId: string) => void;
  onMove: (departmentId: string, parentId: string | null) => void;
  onDragStart: (departmentId: string) => void;
  onDragEnd: () => void;
}) {
  const children = childrenMap.get(department.id) ?? [];
  return (
    <div className="flex flex-col items-center">
      <UnitNode
        department={department}
        departments={departments}
        childCount={children.length}
        selected={selectedId === department.id}
        canManage={canManage}
        dragged={draggedId === department.id}
        dropBlocked={blockedIds.has(department.id) || draggedId === department.id}
        dimmed={filtering && !matchingIds.has(department.id)}
        onSelect={onSelect}
        onMove={onMove}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
      {children.length > 0 ? (
        <div className="flex flex-col items-center">
          <span className="h-6 w-px bg-border" />
          <div className="flex items-start gap-6 border-border border-t pt-6">
            {children.map((child) => (
              <div key={child.id} className="relative flex flex-col items-center">
                <span className="absolute -top-6 h-6 w-px bg-border" />
                <ChartBranch
                  department={child}
                  childrenMap={childrenMap}
                  departments={departments}
                  selectedId={selectedId}
                  canManage={canManage}
                  draggedId={draggedId}
                  blockedIds={blockedIds}
                  matchingIds={matchingIds}
                  filtering={filtering}
                  onSelect={onSelect}
                  onMove={onMove}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function UnitNode({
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
        'flex w-56 flex-col gap-2 rounded-lg border bg-card p-3 text-left transition-colors hover:border-foreground/25',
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
      <div className="flex min-w-0 items-start gap-2">
        {lead ? (
          <ActorAvatar actor={lead} size="md" />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-status-warn/30 bg-status-warn/10 text-status-warn">
            <NetworkIcon className="size-3.5" />
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-sm">{department.name}</span>
            <RowChip tone="neutral">{departmentKindLabel(department.kind)}</RowChip>
          </div>
          <span
            className={cn(
              'truncate text-[11px]',
              lead ? 'text-muted-foreground' : 'text-status-warn',
            )}
          >
            {lead ? `Lead: ${lead.displayName}` : 'No lead assigned'}
          </span>
        </div>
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
