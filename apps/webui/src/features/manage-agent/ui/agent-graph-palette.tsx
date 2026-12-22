import { SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/shared/ui/hover-card';
import {
  GRAPH_GROUP_LABELS,
  GRAPH_GROUP_ORDER,
  type GraphNodeGroup,
  type GraphNodeSpec,
  paletteSpecs,
} from '../model/agent-graph-catalog';
import { graphTypeIcon, graphTypeTint } from './agent-graph-appearance';
export const AGENT_GRAPH_DND_TYPE = 'application/harnesys-graph-node-type';
export interface AgentGraphPaletteProps {
  onAdd: (type: string) => void;
}
export function AgentGraphPalette({ onAdd }: AgentGraphPaletteProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const byGroup = groupPalette(
    paletteSpecs().filter(
      (spec) =>
        needle === '' ||
        spec.label.toLowerCase().includes(needle) ||
        spec.type.includes(needle) ||
        spec.summary.toLowerCase().includes(needle),
    ),
  );
  return (
    <div
      className="pointer-events-auto absolute top-2 left-2 z-10 flex max-h-[calc(100%-1rem)] w-36 flex-col overflow-hidden rounded-lg border border-border/80 bg-popover/95 shadow-md backdrop-blur-sm"
      data-testid="graph-palette"
    >
      <div className="relative shrink-0 border-border/80 border-b">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-1.5 size-3 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          aria-label="Filter nodes"
          placeholder="Add node"
          value={query}
          className="h-7 w-full bg-transparent pr-1.5 pl-5 text-[11px] outline-none placeholder:text-muted-foreground"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-1">
        {GRAPH_GROUP_ORDER.map((group) => {
          const items = byGroup.get(group);
          if (!items || items.length === 0) {
            return null;
          }
          return (
            <div key={group} className="flex flex-col gap-0.5">
              <p className="px-1 pt-0.5 text-[9px] text-muted-foreground uppercase tracking-wider">
                {GRAPH_GROUP_LABELS[group]}
              </p>
              {items.map((spec) => (
                <PaletteItem key={spec.type} spec={spec} onAdd={onAdd} />
              ))}
            </div>
          );
        })}
        {needle !== '' && GRAPH_GROUP_ORDER.every((group) => byGroup.get(group)?.length === 0) ? (
          <p className="px-1 text-[11px] text-muted-foreground">No matching node.</p>
        ) : null}
      </div>
    </div>
  );
}
function PaletteItem({ spec, onAdd }: { spec: GraphNodeSpec; onAdd: (type: string) => void }) {
  const Icon = graphTypeIcon(spec.type);
  const tint = graphTypeTint(spec.type);
  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          <button
            type="button"
            draggable
            aria-label={`Add ${spec.label}`}
            onDragStart={(event) => {
              event.dataTransfer.setData(AGENT_GRAPH_DND_TYPE, spec.type);
              event.dataTransfer.effectAllowed = 'copy';
            }}
            onClick={() => onAdd(spec.type)}
            className={cn(
              'flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-left',
              'transition-colors hover:bg-accent',
            )}
          >
            <span
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-[5px]',
                tint.iconWrap,
              )}
            >
              <Icon className="size-3" />
            </span>
            <span className="truncate text-[11px]">{spec.label}</span>
          </button>
        }
      />
      <HoverCardContent side="right" align="start" className="w-64 space-y-1 p-2.5">
        <p className="font-medium text-[12px] leading-4">{spec.label}</p>
        <p className="font-mono text-[10px] text-muted-foreground">{spec.type}</p>
        <p className="text-[12px] text-muted-foreground leading-4">{spec.description}</p>
      </HoverCardContent>
    </HoverCard>
  );
}
function groupPalette(specs: GraphNodeSpec[]): Map<GraphNodeGroup, GraphNodeSpec[]> {
  const map = new Map<GraphNodeGroup, GraphNodeSpec[]>();
  for (const group of GRAPH_GROUP_ORDER) {
    map.set(group, []);
  }
  for (const spec of specs) {
    map.get(spec.group)?.push(spec);
  }
  return map;
}
