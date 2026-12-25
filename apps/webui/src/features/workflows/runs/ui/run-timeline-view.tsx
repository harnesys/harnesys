import { ArrowUpRightIcon, SearchIcon } from 'lucide-react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { WorkflowStepStatusBadge } from '@/features/workflows/common';
import { formatClockSeconds } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { formatRunDuration } from '../model/run-format';
import { runNodeAppearance } from '../model/run-node-appearance';
import type { RunTimelineEntry } from '../model/run-timeline';
import { TimelineAgentCalls } from './run-timeline-agent-calls';
import { TimelineDecisionSummary } from './run-timeline-decision';
import { TimelineLlmCalls } from './run-timeline-llm-calls';

export interface RunTimelineViewProps {
  orgId: string;
  runId: string;
  entries: readonly RunTimelineEntry[];
  selectedStepId: string | null;
  selectedNodeId: string | null;
  onSelect: (entry: RunTimelineEntry) => void;
  onShowInGraph: (entry: RunTimelineEntry) => void;
}

function rowMatches(entry: RunTimelineEntry, needle: string): boolean {
  if (needle.length === 0) {
    return true;
  }
  return (
    entry.label.toLowerCase().includes(needle) ||
    entry.pathKey.toLowerCase().includes(needle) ||
    entry.nodeId.toLowerCase().includes(needle) ||
    entry.status.toLowerCase().includes(needle)
  );
}

function TimelineRow({
  orgId,
  runId,
  entry,
  timeZone,
  selected,
  onSelect,
  onShowInGraph,
}: {
  orgId: string;
  runId: string;
  entry: RunTimelineEntry;
  timeZone: string;
  selected: boolean;
  onSelect: (entry: RunTimelineEntry) => void;
  onShowInGraph: (entry: RunTimelineEntry) => void;
}) {
  const appearance = runNodeAppearance(entry.nodeType);
  const Icon = appearance.icon;
  return (
    <li
      className="min-w-0"
      data-testid={`run-timeline-row-${entry.stepId}`}
      data-path-key={entry.pathKey}
      data-status={entry.status}
      data-selected={selected ? 'true' : 'false'}
    >
      <div
        className={cn(
          'group flex min-w-0 items-center gap-2 px-3 py-1.5 transition-colors',
          selected ? 'bg-accent/60' : 'hover:bg-accent/40',
        )}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
          onClick={() => onSelect(entry)}
          data-testid={`run-timeline-select-${entry.stepId}`}
        >
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-[6px]',
              appearance.iconWrap,
            )}
            style={{ marginLeft: Math.min(entry.depth, 4) * 8 }}
          >
            <Icon aria-hidden="true" className="size-3.5" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-medium text-xs">{entry.label}</span>
              {entry.attempt > 1 ? (
                <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground">
                  attempt {entry.attempt}
                </span>
              ) : null}
              {entry.isContainer ? (
                <span className="shrink-0 rounded bg-muted px-1 font-mono text-[9px] text-muted-foreground">
                  container
                </span>
              ) : null}
              {entry.childWorkflowRunId !== null ? (
                <span
                  className="shrink-0 rounded bg-sidebar-ring/15 px-1 font-mono text-[9px] text-sidebar-ring"
                  title={`Child run ${entry.childWorkflowRunId}`}
                >
                  subflow run
                </span>
              ) : null}
            </span>
            <span className="flex min-w-0 items-center gap-2 font-mono text-[10px] text-muted-foreground">
              <span className="truncate">{entry.pathKey}</span>
              {entry.errorMessage === null ? null : (
                <span className="truncate text-destructive" title={entry.errorMessage}>
                  {entry.errorMessage}
                </span>
              )}
            </span>
          </span>
          <span className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
            <WorkflowStepStatusBadge status={entry.status} />
            <span className="font-mono text-[10px] text-muted-foreground">
              {entry.startedAt === null ? '—' : formatClockSeconds(entry.startedAt, timeZone)}
              {entry.durationMs === null ? '' : ` · ${formatRunDuration(entry.durationMs)}`}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100"
          title="Show on graph"
          aria-label={`Show ${entry.label} on graph`}
          data-testid={`run-timeline-graph-${entry.stepId}`}
          onClick={() => onShowInGraph(entry)}
        >
          <ArrowUpRightIcon className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {entry.nodeType === 'agent' ? (
        <TimelineAgentCalls orgId={orgId} runId={runId} entry={entry} />
      ) : null}
      {entry.nodeType === 'llm' ? (
        <TimelineLlmCalls orgId={orgId} runId={runId} entry={entry} />
      ) : null}
      {entry.nodeType === 'decision' ? <TimelineDecisionSummary entry={entry} /> : null}
    </li>
  );
}

export function RunTimelineView({
  orgId,
  runId,
  entries,
  selectedStepId,
  selectedNodeId,
  onSelect,
  onShowInGraph,
}: RunTimelineViewProps) {
  const timeZone = useOrgTimeZone();
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const visible = entries.filter((entry) => rowMatches(entry, needle));
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" data-testid="run-timeline">
      <div className="flex shrink-0 items-center gap-2 px-3 py-2">
        <div className="relative min-w-40 max-w-sm flex-1">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={query}
            placeholder="Filter steps…"
            aria-label="Filter timeline steps"
            className="h-7 pl-7 text-xs"
            data-testid="run-timeline-search"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <span className="ml-auto font-mono text-[10px] text-muted-foreground tabular-nums">
          {visible.length === entries.length
            ? `${entries.length} steps`
            : `${visible.length} of ${entries.length} steps`}
        </span>
      </div>
      <ul
        className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0"
        aria-label="Run timeline"
        data-testid="run-timeline-list"
      >
        {visible.length === 0 ? (
          <li className="p-4 text-muted-foreground text-xs" data-testid="run-timeline-empty">
            {entries.length === 0 ? 'No steps recorded yet.' : 'No steps match this filter.'}
          </li>
        ) : (
          visible.map((entry) => {
            const selected =
              entry.stepId === selectedStepId ||
              (selectedStepId === null &&
                selectedNodeId !== null &&
                entry.nodeId === selectedNodeId);
            return (
              <TimelineRow
                key={entry.stepId}
                orgId={orgId}
                runId={runId}
                entry={entry}
                timeZone={timeZone}
                selected={selected}
                onSelect={onSelect}
                onShowInGraph={onShowInGraph}
              />
            );
          })
        )}
      </ul>
    </div>
  );
}
