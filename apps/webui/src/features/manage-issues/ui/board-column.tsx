import type { ActorPublic, AssignAction } from '@harnesys/contracts';
import type { BoardRuleRecord, BoardStatus, IssueRecord } from '@harnesys/studio-shared';
import {
  ArchiveIcon,
  Building2Icon,
  CheckSquareIcon,
  ListChecksIcon,
  PlusIcon,
} from 'lucide-react';
import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import type { Agent } from '@/entities/agent';
import type { Department } from '@/entities/department';
import { useIssueLabelStore } from '@/entities/issue';
import { MOVE_DRAG_MIME } from '@/features/move-project-files';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  canQuickCreate,
  columnDropClassName,
  issueHasRule,
  parseIssueCardDragId,
  ruleAssignActions,
  rulesForStatus,
} from '../model/board-columns';
import { confirmArchiveFinishedIssues } from '../model/issue-dialogs';
import { archiveIssues, moveIssueStatus, startCreateIssue } from '../model/issues';
import { openBoardColumnRulesDialog } from './board-column-rules-dialog';
import { IssueCard } from './issue-card';

export function BoardColumn({
  boardId,
  status,
  issues,
  rules,
  statuses,
  agents,
  actors,
  departments,
  orgId,
}: {
  boardId: string;
  status: BoardStatus;
  issues: IssueRecord[];
  rules: BoardRuleRecord[];
  statuses: BoardStatus[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
  orgId: string;
}) {
  const [dragOver, setDragOver] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const labels = useIssueLabelStore((state) => state.items);
  const quick = canQuickCreate(status);
  const archiveAll = async (): Promise<void> => {
    if (archiving || !(await confirmArchiveFinishedIssues(issues.length))) {
      return;
    }
    setArchiving(true);
    await archiveIssues(orgId, issues);
    setArchiving(false);
  };
  return (
    <section
      aria-label={`${status.label} column`}
      className={cn(
        'flex min-h-0 w-72 shrink-0 flex-col rounded-xl border bg-sidebar/25',
        columnDropClassName(dragOver),
      )}
      data-testid={`issue-column-${status.key}`}
      data-board={boardId}
      onDragOver={(event) => {
        if (
          !event.dataTransfer.types.includes('text/plain') ||
          event.dataTransfer.types.includes(MOVE_DRAG_MIME)
        ) {
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDragOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node)) {
          return;
        }
        setDragOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        const issueId = parseIssueCardDragId(event.dataTransfer);
        if (!issueId || orgId === '') {
          return;
        }
        void moveIssueStatus(orgId, issueId, status.key);
      }}
    >
      <div className="flex h-8 shrink-0 items-center gap-2 px-3">
        <div className="flex min-w-0 items-center gap-2 font-medium text-foreground text-xs uppercase tracking-wider">
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: status.color ?? '#94a3b8' }}
          />
          {status.label}
          <span className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
            {issues.length}
          </span>
        </div>
        {quick ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto size-6 shrink-0 text-muted-foreground hover:text-foreground"
            title={`Create issue in ${status.label}`}
            data-testid={`issue-quick-create-${status.key}`}
            onClick={() => void startCreateIssue(orgId, { boardId, statusKey: status.key })}
          >
            <PlusIcon className="size-3.5" />
            <span className="sr-only">Add to {status.label}</span>
          </Button>
        ) : null}
        {status.category === 'finished' && issues.length > 0 ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto size-6 shrink-0 text-muted-foreground hover:text-foreground"
            title={`Archive all ${status.label} issues`}
            data-testid={`issue-column-archive-${status.key}`}
            disabled={archiving}
            onClick={() => void archiveAll()}
          >
            <ArchiveIcon className="size-3.5" />
            <span className="sr-only">Archive all issues in {status.label}</span>
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 py-1 pb-6">
        {issues.map((issue) => (
          <IssueCard
            key={issue.id}
            issue={issue}
            statuses={statuses}
            labels={labels}
            orgId={orgId}
            ruleMatched={issueHasRule(rules, statuses, issue)}
            onDragStart={() => setDragOver(false)}
          />
        ))}
        {issues.length === 0 ? <EmptyColumn status={status} /> : null}
      </div>
      <ColumnRuleFooter
        boardId={boardId}
        orgId={orgId}
        status={status}
        rules={rules}
        agents={agents}
        actors={actors}
        departments={departments}
      />
    </section>
  );
}

function EmptyColumn({ status }: { status: BoardStatus }) {
  return (
    <div className="flex min-h-[150px] select-none flex-col items-center justify-center rounded-lg border border-dashed px-4 py-10 text-center">
      <div className="mb-2 rounded-full border bg-muted/40 p-2 text-muted-foreground/50">
        <CheckSquareIcon className="size-4" />
      </div>
      <p className="font-medium text-muted-foreground text-xs">No issues</p>
      <p className="mt-0.5 max-w-[165px] text-[9px] text-muted-foreground/60 leading-normal">
        {status.category === 'finished'
          ? 'Tasks completed will appear here.'
          : 'Drag items here or create a new task.'}
      </p>
    </div>
  );
}

function ColumnRuleFooter({
  boardId,
  orgId,
  status,
  rules,
  agents,
  actors,
  departments,
}: {
  boardId: string;
  orgId: string;
  status: BoardStatus;
  rules: BoardRuleRecord[];
  agents: Agent[];
  actors: readonly ActorPublic[];
  departments: readonly Department[];
}) {
  const labels = useIssueLabelStore((state) => state.items);
  const matched = rulesForStatus(rules, status.key).filter(
    (rule) => ruleAssignActions(rule).length > 0,
  );
  return (
    <footer
      className="flex shrink-0 items-end justify-between gap-2 border-t px-3 py-1.5"
      data-testid={`column-rules-${status.key}`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        {matched.length === 0 ? (
          <span className="text-[10px] text-muted-foreground/60 italic">
            No rule — nothing fires here
          </span>
        ) : (
          matched.map((rule) => {
            const labelIds = rule.conditions
              .filter((condition) => condition.type === 'has_label')
              .map((condition) => condition.labelId);
            return ruleAssignActions(rule).map((action, index) => {
              const label =
                labelIds.length > 0 ? labels.find((item) => item.id === labelIds[0]) : undefined;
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
            });
          })
        )}
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        className="shrink-0 text-muted-foreground hover:text-foreground"
        title="Edit column rules"
        data-testid={`column-rules-edit-${status.key}`}
        onClick={() => void openBoardColumnRulesDialog(orgId, boardId, status.key)}
      >
        <ListChecksIcon className="size-3.5" />
        <span className="sr-only">Edit rules for {status.label}</span>
      </Button>
    </footer>
  );
}

function AssignTargetMark({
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
