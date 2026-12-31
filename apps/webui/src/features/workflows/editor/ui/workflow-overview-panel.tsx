import type {
  WorkflowDefinition,
  WorkflowDefinitionStatus,
  WorkflowSpec,
} from '@harnesys/contracts';
import { drillBreadcrumbs, type WorkflowCanvasIssueInput } from '@/features/workflows/common';
import { workflowVersionLabel } from '@/features/workflows/library';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { resolveWorkflowValidationIssueLocation } from '../model/workflow-validation';

function issuePrefix(spec: WorkflowSpec, issue: WorkflowCanvasIssueInput): string | undefined {
  const location = resolveWorkflowValidationIssueLocation(spec, issue);
  if (location === null) {
    return issue.nodeId;
  }
  const container =
    location.drillPath.length > 0
      ? drillBreadcrumbs(spec.graph, location.drillPath).at(-1)?.label
      : undefined;
  const nodeId = location.nodeId;
  if (nodeId === undefined) {
    return container;
  }
  if (container === undefined) {
    return nodeId;
  }
  return `${container} / ${nodeId}`;
}

function isNavigable(spec: WorkflowSpec, issue: WorkflowCanvasIssueInput): boolean {
  const location = resolveWorkflowValidationIssueLocation(spec, issue);
  return location !== null && (location.nodeId !== undefined || location.drillPath.length > 0);
}

function statusLabel(status: WorkflowDefinitionStatus): string {
  if (status === 'active') {
    return 'Active';
  }
  if (status === 'draft') {
    return 'Draft';
  }
  return 'Archived';
}

export interface WorkflowOverviewPanelProps {
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  issues: readonly WorkflowCanvasIssueInput[];
  onSelectIssue?: (issue: WorkflowCanvasIssueInput) => void;
  context?: 'graph' | 'workflow';
  onOpenGraph?: () => void;
  testId?: string;
}

export function WorkflowOverviewPanel({
  definition,
  spec,
  issues,
  onSelectIssue,
  context = 'graph',
  onOpenGraph,
  testId = 'workflow-graph-overview',
}: WorkflowOverviewPanelProps) {
  const description = definition.description.trim() || spec.meta.description?.trim() || '';
  const tags = definition.tags.length > 0 ? definition.tags : spec.meta.tags;
  const phaseTitles = spec.phases.map((phase) => phase.title);
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid={testId}>
      <header className="flex shrink-0 items-center gap-2 border-border border-b px-3 py-2">
        <h2 className="font-medium text-xs">Workflow</h2>
        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {statusLabel(definition.status)}
        </span>
        {context === 'workflow' && onOpenGraph !== undefined ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="ml-auto h-6 px-1.5 text-[11px]"
            data-testid="workflow-overview-open-graph"
            onClick={onOpenGraph}
          >
            Open graph
          </Button>
        ) : null}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        {description.length > 0 ? (
          <p className="text-[11px] text-muted-foreground leading-relaxed">{description}</p>
        ) : null}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[11px]">
          <dt className="text-muted-foreground">Slug</dt>
          <dd className="truncate font-mono text-[10px]">{definition.slug}</dd>
          <dt className="text-muted-foreground">Version</dt>
          <dd>{workflowVersionLabel(definition)}</dd>
          <dt className="text-muted-foreground">Graph</dt>
          <dd>
            {spec.graph.nodes.length} nodes · {spec.graph.edges.length} edges
          </dd>
          {phaseTitles.length === 0 ? null : (
            <>
              <dt className="text-muted-foreground">Phases</dt>
              <dd className="truncate" title={phaseTitles.join(', ')}>
                {phaseTitles.length} · {phaseTitles.join(', ')}
              </dd>
            </>
          )}
          {definition.runCount === undefined ? null : (
            <>
              <dt className="text-muted-foreground">Runs</dt>
              <dd>{definition.runCount}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Updated</dt>
          <dd>{relativeTimeText(definition.updatedAt)}</dd>
        </dl>
        {tags.length > 0 ? (
          <section className="flex flex-col gap-1.5" aria-label="Tags">
            <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
              Tags
            </h3>
            <div className="flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          </section>
        ) : null}
        <section className="flex flex-col gap-1.5" aria-label="Validation">
          <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            Validation ({issues.length})
          </h3>
          {issues.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No issues.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {issues.map((issue, index) => {
                const navigable = isNavigable(spec, issue);
                const prefix = issuePrefix(spec, issue);
                return (
                  <li key={`${index}-${issue.message}`}>
                    <button
                      type="button"
                      disabled={!navigable || onSelectIssue === undefined}
                      className={cn(
                        'w-full rounded-md border px-2 py-1.5 text-left text-[11px] leading-snug',
                        issue.severity === 'warning'
                          ? 'border-amber-500/25 bg-amber-500/5 text-amber-700 dark:text-amber-300'
                          : 'border-destructive/25 bg-destructive/5 text-destructive',
                        navigable && onSelectIssue !== undefined && 'hover:bg-accent',
                      )}
                      onClick={() => {
                        if (navigable) {
                          onSelectIssue?.(issue);
                        }
                      }}
                    >
                      {prefix === undefined ? null : (
                        <span className="font-mono text-[10px] opacity-70">{prefix}: </span>
                      )}
                      {issue.message}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
