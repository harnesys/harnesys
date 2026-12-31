import type { WorkflowSpec } from '@harnesys/contracts';
import { drillBreadcrumbs, type WorkflowCanvasIssueInput } from '@/features/workflows/common';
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

export interface WorkflowOverviewPanelProps {
  spec: WorkflowSpec;
  issues: readonly WorkflowCanvasIssueInput[];
  onSelectIssue?: (issue: WorkflowCanvasIssueInput) => void;
  context?: 'graph' | 'workflow';
  onOpenGraph?: () => void;
  testId?: string;
}

export function WorkflowOverviewPanel({
  spec,
  issues,
  onSelectIssue,
  context = 'graph',
  onOpenGraph,
  testId = 'workflow-graph-overview',
}: WorkflowOverviewPanelProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid={testId}>
      <header className="flex shrink-0 items-center gap-2 border-border border-b px-3 py-2">
        <h2 className="font-medium text-xs">Validation ({issues.length})</h2>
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
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {issues.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            No issues. Select a node or edge to inspect it.
          </p>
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
      </div>
    </div>
  );
}
