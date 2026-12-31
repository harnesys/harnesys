import type { WorkflowSpec } from '@harnesys/contracts';
import { AlertTriangleIcon, ArchiveIcon, CheckIcon, LayersIcon, PencilIcon } from 'lucide-react';
import { drillBreadcrumbs, type WorkflowCanvasIssueInput } from '@/features/workflows/common';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { resolveWorkflowValidationIssueLocation } from '../model/workflow-validation';
import type { WorkflowSaveAction } from './workflow-detail-helpers';

export interface WorkflowOverviewContainer {
  key: string;
  label: string;
  testId: string;
  onOpen: () => void;
}

export interface WorkflowOverviewStatus {
  tone: 'ok' | 'warn' | 'danger' | 'muted';
  label: string;
  description: string;
}

export function workflowOverviewStatus(input: {
  archived: boolean;
  saveAction: WorkflowSaveAction;
  errors: number;
  warnings: number;
}): WorkflowOverviewStatus {
  if (input.archived) {
    return {
      tone: 'muted',
      label: 'Archived — read-only',
      description: 'Restore this workflow to edit, publish or run it.',
    };
  }
  if (input.errors > 0) {
    return {
      tone: 'danger',
      label: `${input.errors} validation ${input.errors === 1 ? 'error' : 'errors'}`,
      description: 'Fix validation errors before saving or publishing.',
    };
  }
  if (input.saveAction === 'save') {
    return {
      tone: 'warn',
      label: 'Unsaved changes',
      description: 'Save the draft to keep these graph changes.',
    };
  }
  if (input.saveAction === 'publish') {
    return {
      tone: 'warn',
      label: 'Draft ready to publish',
      description: 'The saved draft is not published yet. Publish it to run this version.',
    };
  }
  return {
    tone: 'ok',
    label: 'Published and up to date',
    description: 'The saved draft matches the published version.',
  };
}

const STATUS_ICON = {
  ok: CheckIcon,
  warn: PencilIcon,
  danger: AlertTriangleIcon,
  muted: ArchiveIcon,
} as const;

const STATUS_TONE = {
  ok: 'border-status-ok/30 bg-status-ok/10 text-status-ok',
  warn: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  danger: 'border-destructive/30 bg-destructive/10 text-destructive',
  muted: 'border-border bg-muted/30 text-muted-foreground',
} as const;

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
  saveAction: WorkflowSaveAction;
  archived: boolean;
  versionLabel: string;
  graphLabel?: string;
  nodeCount: number;
  edgeCount: number;
  containers?: readonly WorkflowOverviewContainer[];
  onSelectIssue?: (issue: WorkflowCanvasIssueInput) => void;
  context?: 'graph' | 'workflow';
  onOpenGraph?: () => void;
  testId?: string;
}

export function WorkflowOverviewPanel({
  spec,
  issues,
  saveAction,
  archived,
  versionLabel,
  graphLabel,
  nodeCount,
  edgeCount,
  containers,
  onSelectIssue,
  context = 'graph',
  onOpenGraph,
  testId = 'workflow-graph-overview',
}: WorkflowOverviewPanelProps) {
  const errorCount = issues.filter((issue) => (issue.severity ?? 'error') === 'error').length;
  const warningCount = issues.length - errorCount;
  const status = workflowOverviewStatus({
    archived,
    saveAction,
    errors: errorCount,
    warnings: warningCount,
  });
  const StatusIcon = STATUS_ICON[status.tone];
  const hasErrors = errorCount > 0;
  const hasWarnings = warningCount > 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid={testId}>
      <header className="flex shrink-0 flex-col gap-0.5 border-border border-b px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="font-medium text-xs">Workflow overview</span>
          {archived ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              archived
            </span>
          ) : null}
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
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {spec.meta.name} · {versionLabel}
          {graphLabel === undefined ? '' : ` · ${graphLabel}`}
        </p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
        <section
          aria-label="Workflow status"
          className={cn('flex flex-col gap-2 rounded-lg border p-2.5', STATUS_TONE[status.tone])}
          data-testid="workflow-overview-status"
        >
          <div className="flex items-start gap-2">
            <StatusIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-medium text-xs">{status.label}</p>
              <p className="mt-0.5 text-[11px] leading-snug opacity-80">{status.description}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] opacity-75">
            <span>
              {nodeCount} {nodeCount === 1 ? 'node' : 'nodes'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {edgeCount} {edgeCount === 1 ? 'edge' : 'edges'}
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="workflow-overview-errors">
              {errorCount} {errorCount === 1 ? 'error' : 'errors'}
            </span>
            <span aria-hidden="true">·</span>
            <span data-testid="workflow-overview-warnings">
              {warningCount} {warningCount === 1 ? 'warning' : 'warnings'}
            </span>
          </div>
        </section>
        <section className="flex flex-col gap-1.5" aria-label="Validation">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
              Validation ({issues.length})
            </h3>
            {hasErrors || hasWarnings ? (
              <span className="flex items-center gap-1.5 text-[10px]">
                {hasErrors ? (
                  <span className="text-destructive">
                    {errorCount} error{errorCount === 1 ? '' : 's'}
                  </span>
                ) : null}
                {hasWarnings ? (
                  <span className="text-status-warn">
                    {warningCount} warning{warningCount === 1 ? '' : 's'}
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>
          {issues.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">No validation issues.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {issues.map((issue, index) => {
                const location = resolveWorkflowValidationIssueLocation(spec, issue);
                const navigable = isNavigable(spec, issue);
                const prefix = issuePrefix(spec, issue);
                const containerLabel =
                  location !== null && location.drillPath.length > 0
                    ? drillBreadcrumbs(spec.graph, location.drillPath).at(-1)?.label
                    : undefined;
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
                      title={containerLabel}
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
        {containers !== undefined && containers.length > 0 ? (
          <section className="flex flex-col gap-1.5" aria-label="Nested graphs">
            <h3 className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
              Nested graphs
            </h3>
            <div className="flex flex-col gap-1">
              {containers.map((container) => (
                <Button
                  key={container.key}
                  type="button"
                  size="xs"
                  variant="outline"
                  className="justify-start gap-1.5"
                  data-testid={container.testId}
                  onClick={container.onOpen}
                >
                  <LayersIcon aria-hidden="true" className="size-3 shrink-0" />
                  <span className="truncate">Open {container.label}</span>
                </Button>
              ))}
            </div>
          </section>
        ) : null}
        <section
          className="flex flex-col gap-1 text-[10px] text-muted-foreground"
          aria-label="Editing tips"
        >
          <h3 className="font-medium text-muted-foreground uppercase tracking-wide">Quick guide</h3>
          <p className="leading-snug">
            {context === 'graph'
              ? 'Click a node to edit it. Drag from a handle to connect nodes. Double-click a container to open its nested graph.'
              : 'Use Graph to edit steps, Runs to inspect executions and Settings for schemas, publish actions and versions.'}
          </p>
        </section>
      </div>
    </div>
  );
}
