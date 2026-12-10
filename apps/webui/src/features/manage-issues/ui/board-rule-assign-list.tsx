import type { ActorPublic, AssignAction } from '@harnesys/contracts';
import type { BoardRuleRecord } from '@harnesys/studio-shared';
import { Building2Icon } from 'lucide-react';
import { ActorAvatar } from '@/entities/actor';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIssueLabelStore } from '@/entities/issue';
import { cn } from '@/shared/lib/utils';
import { ruleAssignActions } from '../model/board-columns';

export function AssignTargetMark({
  action,
  agents,
  actors,
  departments,
}: {
  action: AssignAction;
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
}) {
  const { target } = action;
  if (target.kind === 'assignee-department-lead') {
    return <span className="truncate font-medium text-muted-foreground">Assignee's unit lead</span>;
  }
  if (target.kind === 'department-lead') {
    const department = departments.find((item) => item.id === target.departmentId);
    return (
      <span className="flex min-w-0 items-center gap-1">
        <Building2Icon className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium text-muted-foreground">
          {department?.name ?? 'unit'} lead
        </span>
      </span>
    );
  }
  const actor = actors.find((item) => item.id === target.actorId);
  if (actor) {
    return (
      <span className="flex min-w-0 items-center gap-1">
        <ActorAvatar actor={actor} size="xs" />
        <span className="max-w-24 truncate font-medium text-muted-foreground">
          {actor.displayName}
        </span>
      </span>
    );
  }
  const agent = agents.find((item) => item.id === target.actorId);
  return (
    <span className="max-w-24 truncate font-medium text-muted-foreground">
      {agent?.name ?? 'actor'}
    </span>
  );
}

interface AssignEntry {
  rule: BoardRuleRecord;
  action: AssignAction;
  labelId: string | undefined;
  index: number;
}

function entryLabelId(rule: BoardRuleRecord): string | undefined {
  return rule.conditions.find((condition) => condition.type === 'has_label')?.labelId;
}

export function RuleAssignList({
  rules,
  agents,
  actors,
  departments,
  limit,
  className,
}: {
  rules: BoardRuleRecord[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  limit?: number;
  className?: string;
}) {
  const labels = useIssueLabelStore((state) => state.items);
  const entries: AssignEntry[] = rules.flatMap((rule) => {
    const labelId = entryLabelId(rule);
    return ruleAssignActions(rule).map((action, index) => ({ rule, action, labelId, index }));
  });
  const shown = limit === undefined ? entries : entries.slice(0, limit);
  const hidden = entries.length - shown.length;
  return (
    <div className={cn('min-w-0 space-y-0.5', className)}>
      {shown.map(({ rule, action, labelId, index }) => {
        const label =
          labelId === undefined ? undefined : labels.find((item) => item.id === labelId);
        return (
          <div
            key={`${rule.id}-${index}`}
            className="flex min-w-0 items-center gap-1.5 text-[10px]"
          >
            {label ? (
              <>
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: label.color }}
                />
                <span className="max-w-20 truncate" title={label.title}>
                  {label.title}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground/70 italic">any label</span>
            )}
            <span className="shrink-0 text-muted-foreground/50">→</span>
            <AssignTargetMark
              action={action}
              agents={agents}
              actors={actors}
              departments={departments}
            />
          </div>
        );
      })}
      {hidden > 0 ? (
        <span className="block text-[10px] text-muted-foreground/60">+{hidden} more</span>
      ) : null}
    </div>
  );
}
