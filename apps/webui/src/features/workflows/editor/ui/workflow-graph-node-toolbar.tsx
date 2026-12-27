import type { WorkflowNodeType } from '@harnesys/contracts';
import { Fragment } from 'react';
import { workflowNodeAppearance } from '@/features/workflows/common';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import {
  WORKFLOW_NODE_CATALOG,
  WORKFLOW_NODE_GROUP_LABELS,
  WORKFLOW_NODE_GROUP_ORDER,
  type WorkflowNodeCatalogGroup,
  type WorkflowNodeTypeInfo,
} from '../model/workflow-catalog';
import './workflow-graph-node-toolbar.css';

export const WORKFLOW_GRAPH_DND_TYPE = 'application/x-harnesys-workflow-node-type';

interface PaletteGroup {
  id: string;
  label: string;
  entries: WorkflowNodeTypeInfo[];
}

function buildPaletteGroups(): PaletteGroup[] {
  const grouped = new Map<WorkflowNodeCatalogGroup, WorkflowNodeTypeInfo[]>();
  for (const group of WORKFLOW_NODE_GROUP_ORDER) {
    grouped.set(group, []);
  }
  const failureEntries: WorkflowNodeTypeInfo[] = [];
  for (const entry of WORKFLOW_NODE_CATALOG) {
    if (entry.type === 'fail') {
      failureEntries.push(entry);
      continue;
    }
    grouped.get(entry.group)?.push(entry);
  }
  const groups: PaletteGroup[] = WORKFLOW_NODE_GROUP_ORDER.flatMap((group) => {
    const entries = grouped.get(group) ?? [];
    return entries.length === 0
      ? []
      : [{ id: group, label: WORKFLOW_NODE_GROUP_LABELS[group], entries }];
  });
  if (failureEntries.length > 0) {
    groups.push({ id: 'failure', label: 'Failure', entries: failureEntries });
  }
  return groups;
}

export function WorkflowGraphNodeToolbar({ onAdd }: { onAdd: (type: WorkflowNodeType) => void }) {
  const groups = buildPaletteGroups();
  return (
    <div
      role="toolbar"
      aria-label="Add workflow nodes"
      aria-orientation="horizontal"
      className="scrollbar-none pointer-events-auto absolute top-3 left-1/2 z-10 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-3 overflow-x-auto rounded-2xl border border-border bg-popover px-2.5 py-2"
      data-testid="workflow-palette"
    >
      {groups.map((group, index) => (
        <Fragment key={group.id}>
          {index === 0 ? null : (
            <span aria-hidden="true" className="workflow-palette-divider mx-0.5" />
          )}
          <fieldset
            aria-label={group.label}
            className="m-0 flex shrink-0 items-center gap-3 border-0 p-0"
          >
            {group.entries.map((entry) => (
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
            data-tone={appearance.tint}
            onDragStart={(event) => {
              event.dataTransfer.setData(WORKFLOW_GRAPH_DND_TYPE, entry.type);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => onAdd(entry.type)}
            className="workflow-palette-tile flex size-7 shrink-0 cursor-grab items-center justify-center rounded-lg outline-none active:translate-y-px active:cursor-grabbing"
          />
        }
      >
        <Icon className="size-4" aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6} className="flex-col items-start gap-0.5">
        <span className="font-medium text-foreground">{appearance.label}</span>
        <span className="text-muted-foreground">{entry.description}</span>
      </TooltipContent>
    </Tooltip>
  );
}
