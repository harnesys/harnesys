import type { WorkflowNodeType } from '@harnesys/contracts';
import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { workflowNodeAppearance } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import {
  WORKFLOW_NODE_CATALOG,
  WORKFLOW_NODE_GROUP_LABELS,
  WORKFLOW_NODE_GROUP_ORDER,
  type WorkflowNodeCatalogGroup,
  type WorkflowNodeTypeInfo,
} from '../model/workflow-catalog';

export const WORKFLOW_GRAPH_DND_TYPE = 'application/x-harnesys-workflow-node-type';

export function WorkflowGraphPalette({ onAdd }: { onAdd: (type: WorkflowNodeType) => void }) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visible = WORKFLOW_NODE_CATALOG.filter(
    (entry) =>
      needle.length === 0 ||
      entry.type.toLowerCase().includes(needle) ||
      entry.description.toLowerCase().includes(needle) ||
      workflowNodeAppearance(entry.type).label.toLowerCase().includes(needle),
  );
  const grouped = new Map<WorkflowNodeCatalogGroup, WorkflowNodeTypeInfo[]>();
  for (const group of WORKFLOW_NODE_GROUP_ORDER) {
    grouped.set(group, []);
  }
  for (const entry of visible) {
    grouped.get(entry.group)?.push(entry);
  }
  return (
    <div
      className="pointer-events-auto absolute top-2 left-2 z-10 flex max-h-[calc(100%-1rem)] w-40 flex-col overflow-hidden rounded-lg border border-border/80 bg-popover/95 shadow-md backdrop-blur-sm"
      data-testid="workflow-palette"
    >
      <div className="relative shrink-0 border-border/80 border-b">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-1.5 size-3 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          aria-label="Filter workflow nodes"
          placeholder="Add node"
          value={query}
          className="h-7 w-full bg-transparent pr-1.5 pl-5 text-[11px] outline-none placeholder:text-muted-foreground"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-1">
        {WORKFLOW_NODE_GROUP_ORDER.map((group) => {
          const entries = grouped.get(group) ?? [];
          if (entries.length === 0) {
            return null;
          }
          return (
            <div key={group} className="flex flex-col gap-0.5">
              <p className="px-1 pt-0.5 text-[9px] text-muted-foreground uppercase tracking-wider">
                {WORKFLOW_NODE_GROUP_LABELS[group]}
              </p>
              {entries.map((entry) => (
                <PaletteItem key={entry.type} entry={entry} onAdd={onAdd} />
              ))}
            </div>
          );
        })}
        {visible.length === 0 ? (
          <p className="px-1 text-[11px] text-muted-foreground">No matching node.</p>
        ) : null}
      </div>
    </div>
  );
}

function PaletteItem({
  entry,
  onAdd,
}: {
  entry: WorkflowNodeTypeInfo;
  onAdd: (type: WorkflowNodeType) => void;
}) {
  const appearance = workflowNodeAppearance(entry.type);
  const Icon = appearance.icon;
  return (
    <button
      type="button"
      draggable
      title={entry.description}
      aria-label={`Add ${appearance.label}`}
      data-testid={`workflow-palette-${entry.type}`}
      onDragStart={(event) => {
        event.dataTransfer.setData(WORKFLOW_GRAPH_DND_TYPE, entry.type);
        event.dataTransfer.effectAllowed = 'copy';
      }}
      onClick={() => onAdd(entry.type)}
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left transition-colors hover:bg-accent',
      )}
    >
      <span
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-[5px]',
          appearance.iconWrap,
        )}
      >
        <Icon className="size-3" aria-hidden="true" />
      </span>
      <span className="truncate text-[11px]">{appearance.label}</span>
    </button>
  );
}
