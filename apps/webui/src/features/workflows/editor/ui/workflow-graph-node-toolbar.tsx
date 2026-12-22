import type { WorkflowNodeType } from '@harnesys/contracts';
import { Fragment } from 'react';
import { workflowNodeAppearance } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import {
  WORKFLOW_NODE_CATALOG,
  WORKFLOW_NODE_GROUP_LABELS,
  WORKFLOW_NODE_GROUP_ORDER,
  type WorkflowNodeCatalogGroup,
  type WorkflowNodeTypeInfo,
} from '../model/workflow-catalog';

export const WORKFLOW_GRAPH_DND_TYPE = 'application/x-harnesys-workflow-node-type';

export function WorkflowGraphNodeToolbar({ onAdd }: { onAdd: (type: WorkflowNodeType) => void }) {
  const grouped = new Map<WorkflowNodeCatalogGroup, WorkflowNodeTypeInfo[]>();
  for (const group of WORKFLOW_NODE_GROUP_ORDER) {
    grouped.set(group, []);
  }
  for (const entry of WORKFLOW_NODE_CATALOG) {
    grouped.get(entry.group)?.push(entry);
  }
  const groups = WORKFLOW_NODE_GROUP_ORDER.flatMap((group) => {
    const entries = grouped.get(group) ?? [];
    return entries.length === 0 ? [] : [{ group, entries }];
  });
  return (
    <div
      role="toolbar"
      aria-label="Add workflow nodes"
      aria-orientation="horizontal"
      className="scrollbar-none pointer-events-auto absolute top-2 left-1/2 z-10 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-lg border border-border/80 bg-popover/95 px-1.5 py-1 shadow-md backdrop-blur-sm"
      data-testid="workflow-palette"
    >
      {groups.map(({ group, entries }, index) => (
        <Fragment key={group}>
          {index === 0 ? null : (
            <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          )}
          <fieldset
            aria-label={WORKFLOW_NODE_GROUP_LABELS[group]}
            className="m-0 flex shrink-0 items-center gap-0.5 border-0 p-0"
          >
            {entries.map((entry) => (
              <NodeButton key={entry.type} entry={entry} onAdd={onAdd} />
            ))}
          </fieldset>
        </Fragment>
      ))}
    </div>
  );
}

function NodeButton({
  entry,
  onAdd,
}: {
  entry: WorkflowNodeTypeInfo;
  onAdd: (type: WorkflowNodeType) => void;
}) {
  const appearance = workflowNodeAppearance(entry.type);
  const Icon = appearance.icon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            draggable
            aria-label={`Add ${appearance.label}`}
            data-testid={`workflow-palette-${entry.type}`}
            onDragStart={(event) => {
              event.dataTransfer.setData(WORKFLOW_GRAPH_DND_TYPE, entry.type);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => onAdd(entry.type)}
            className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 active:translate-y-px active:cursor-grabbing"
          />
        }
      >
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-[5px]',
            appearance.iconWrap,
          )}
        >
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6} className="flex-col items-start gap-0.5">
        <span className="font-medium text-foreground">{appearance.label}</span>
        <span className="text-muted-foreground">{entry.description}</span>
      </TooltipContent>
    </Tooltip>
  );
}
