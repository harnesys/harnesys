import { ActorAvatar } from '@/entities/actor';
import type { Department } from '@/entities/department';
import { departmentKindLabel, departmentMemberCount } from '@/entities/department';
import { RowChip } from '@/shared/ui/capability-rows';
import { childrenByParent } from '../model/structure';

export function OrgChart({ departments }: { departments: readonly Department[] }) {
  const children = childrenByParent(departments);
  const roots = children.get(null) ?? [];
  if (roots.length === 0) {
    return (
      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-muted-foreground text-sm">
        No units to chart yet.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="structure-org-chart">
      {roots.map((department) => (
        <OrgChartBranch
          key={department.id}
          department={department}
          childrenMap={children}
          depth={0}
        />
      ))}
    </div>
  );
}

function OrgChartBranch({
  department,
  childrenMap,
  depth,
}: {
  department: Department;
  childrenMap: Map<string | null, Department[]>;
  depth: number;
}) {
  const children = childrenMap.get(department.id) ?? [];
  return (
    <div className="flex flex-col gap-2">
      <div
        className="rounded-lg border border-border/70 bg-card px-3 py-2"
        style={{ marginLeft: depth * 20 }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="font-medium text-sm">{department.name}</span>
          <RowChip tone="neutral">{departmentKindLabel(department.kind)}</RowChip>
          <span className="text-[11px] text-muted-foreground">
            {departmentMemberCount(department)} member
            {departmentMemberCount(department) === 1 ? '' : 's'}
          </span>
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
          {department.lead ? (
            <>
              <ActorAvatar actor={department.lead} size="xs" />
              <span className="truncate">Lead: {department.lead.displayName}</span>
            </>
          ) : (
            <span className="text-status-warn">Leaderless</span>
          )}
        </div>
        {department.description ? (
          <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
            {department.description}
          </p>
        ) : null}
      </div>
      {children.length > 0 ? (
        <div className="flex flex-col gap-2 border-border/50 border-l" style={{ marginLeft: 12 }}>
          {children.map((child) => (
            <OrgChartBranch
              key={child.id}
              department={child}
              childrenMap={childrenMap}
              depth={depth + 1}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
