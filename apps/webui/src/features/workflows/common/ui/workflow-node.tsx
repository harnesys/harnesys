import type { WorkflowNode } from '@harnesys/contracts';
import { Handle, type NodeProps, Position } from '@xyflow/react';
import { AlertTriangleIcon, LockIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  isWorkflowContainer,
  workflowContainerSummary,
  workflowNodeLabel,
} from '../model/graph-drill';
import type {
  WorkflowCanvasNode,
  WorkflowNodeIssue,
  WorkflowNodeOverlay,
} from '../model/graph-types';
import { workflowNodeHandles } from '../model/node-handles';
import { formatWorkflowDuration, workflowStepStatusVisual } from '../model/step-status';
import { workflowNodeAppearance } from './workflow-node-appearance';
import { WorkflowForeachProgress } from './workflow-status';

function issueCounts(issues: readonly WorkflowNodeIssue[] | undefined): {
  errors: number;
  warnings: number;
} {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues ?? []) {
    if (issue.severity === 'error') {
      errors += 1;
    } else {
      warnings += 1;
    }
  }
  return { errors, warnings };
}

function nodeTitle(
  issues: readonly WorkflowNodeIssue[] | undefined,
  extra: string | undefined,
): string | undefined {
  const lines: string[] = [];
  for (const issue of issues ?? []) {
    lines.push(issue.message);
  }
  if (extra !== undefined && extra.length > 0) {
    lines.push(extra);
  }
  return lines.length === 0 ? undefined : lines.join('\n');
}

function nodeBorderClass(errors: number, warnings: number, status: string | undefined): string {
  if (errors > 0 || status === 'failed' || status === 'indeterminate') {
    return 'border-destructive/70';
  }
  if (warnings > 0 || status === 'waiting' || status === 'waiting_capacity') {
    return 'border-amber-500/60';
  }
  return 'border-border';
}

function handleClass(base: string): string {
  return cn('!size-2 !border-0', base);
}

function TargetHandle({
  node,
  rankdir,
  className,
}: {
  node: WorkflowNode;
  rankdir: 'LR' | 'TB';
  className: string;
}) {
  if (node.type === 'start') {
    return null;
  }
  return (
    <Handle
      type="target"
      position={rankdir === 'TB' ? Position.Top : Position.Left}
      className={handleClass(className)}
    />
  );
}

function SourceHandles({
  node,
  rankdir,
  handleClassName,
}: {
  node: WorkflowNode;
  rankdir: 'LR' | 'TB';
  handleClassName: string;
}) {
  const handles = workflowNodeHandles(node);
  if (handles.length === 0) {
    return null;
  }
  if (rankdir === 'TB') {
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 border-border/60 border-t px-2 pt-1 pb-2">
        {handles.map((handle) => (
          <span
            key={handle.id}
            className="relative inline-flex items-center gap-1 font-mono text-[9px] text-muted-foreground"
            data-testid={`workflow-node-handle-${handle.id}`}
          >
            {handle.label}
            <Handle
              id={handle.id}
              type="source"
              position={Position.Bottom}
              className={handleClass(handleClassName)}
            />
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="flex flex-col border-border/60 border-t">
      {handles.map((handle) => (
        <div
          key={handle.id}
          className="relative flex items-center justify-end pr-2.5"
          data-testid={`workflow-node-handle-${handle.id}`}
        >
          <span className="font-mono text-[9px] text-muted-foreground">{handle.label}</span>
          <Handle
            id={handle.id}
            type="source"
            position={Position.Right}
            className={handleClass(handleClassName)}
          />
        </div>
      ))}
    </div>
  );
}

function NodeStatusRow({ overlay }: { overlay: WorkflowNodeOverlay | undefined }) {
  if (overlay?.status === undefined) {
    return null;
  }
  const visual = workflowStepStatusVisual(overlay.status);
  const showDuration = overlay.durationMs !== undefined && overlay.durationMs !== null;
  return (
    <div className="flex min-w-0 items-center gap-1.5 px-2.5 pb-1.5 text-[10px] leading-3">
      <StatusDot tone={visual.tone} label={visual.label} />
      <span className="min-w-0 truncate text-muted-foreground">{visual.label}</span>
      {overlay.attempt !== undefined && overlay.attempt > 0 ? (
        <span className="ml-auto shrink-0 font-mono text-[9px] text-muted-foreground">
          attempt {overlay.attempt}
        </span>
      ) : null}
      {showDuration ? (
        <span className="ml-auto shrink-0 font-mono text-[9px] text-muted-foreground tabular-nums">
          {formatWorkflowDuration(overlay.durationMs)}
        </span>
      ) : null}
    </div>
  );
}

function NodeIssuesBadge({
  nodeId,
  errors,
  warnings,
}: {
  nodeId: string;
  errors: number;
  warnings: number;
}) {
  if (errors === 0 && warnings === 0) {
    return null;
  }
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded px-1 font-mono text-[9px]',
        errors > 0
          ? 'bg-destructive/10 text-destructive'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
      )}
      data-testid={`workflow-node-issues-${nodeId}`}
    >
      <AlertTriangleIcon aria-hidden="true" className="size-2.5" />
      {errors + warnings}
    </span>
  );
}

export function WorkflowNodeView({ data, selected }: NodeProps<WorkflowCanvasNode>) {
  const { node, overlay, issues } = data;
  const rankdir = data.rankdir ?? 'LR';
  const appearance = workflowNodeAppearance(node.type);
  const Icon = appearance.icon;
  const { errors, warnings } = issueCounts(issues);
  const title = nodeTitle(issues, overlay?.errorMessage ?? overlay?.lockedReason);
  const containerSummary = isWorkflowContainer(node) ? workflowContainerSummary(node) : undefined;
  return (
    <section
      className={cn(
        'flex flex-col overflow-hidden rounded-lg border bg-card text-foreground shadow-xs',
        isWorkflowContainer(node) ? 'w-[268px]' : 'w-60',
        nodeBorderClass(errors, warnings, overlay?.status),
        selected && 'ring-1 ring-sidebar-ring',
        overlay?.locked === true && 'opacity-80',
      )}
      title={title}
      data-testid={`workflow-node-${node.id}`}
      data-node-type={node.type}
      data-status={overlay?.status ?? 'none'}
      aria-label={`${workflowNodeLabel(node)} (${appearance.label})`}
    >
      <TargetHandle node={node} rankdir={rankdir} className={appearance.handle} />
      <div className="flex min-w-0 items-start gap-2 px-2.5 py-2">
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-[6px]',
            appearance.iconWrap,
          )}
        >
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-[12px] leading-4">{workflowNodeLabel(node)}</p>
          <p
            className={cn(
              'flex min-w-0 items-center gap-1 truncate font-mono text-[10px] leading-3',
              appearance.labelClass,
            )}
          >
            <span>{appearance.label}</span>
            {node.label === undefined ? null : (
              <span className="truncate text-muted-foreground">· {node.id}</span>
            )}
          </p>
        </div>
        {overlay?.locked === true ? (
          <LockIcon
            aria-hidden="true"
            className="mt-0.5 size-3 shrink-0 text-muted-foreground"
            data-testid={`workflow-node-lock-${node.id}`}
          />
        ) : null}
        <NodeIssuesBadge nodeId={node.id} errors={errors} warnings={warnings} />
      </div>
      <NodeStatusRow overlay={overlay} />
      {overlay?.progress === undefined ? null : (
        <div className="px-2.5 pb-2">
          <WorkflowForeachProgress
            progress={overlay.progress}
            testId={`workflow-node-progress-${node.id}`}
          />
        </div>
      )}
      {overlay?.errorMessage === undefined ? null : (
        <p
          className="line-clamp-2 break-words px-2.5 pb-1.5 text-[10px] text-destructive leading-snug"
          title={overlay.errorMessage}
        >
          {overlay.errorMessage}
        </p>
      )}
      {containerSummary === undefined ? null : (
        <div className="flex items-center gap-1 border-border/50 border-t px-2.5 py-1 text-[9px] text-muted-foreground">
          <span>{containerSummary}</span>
          {data.drillable === true ? (
            <span className="ml-auto font-mono text-[9px] opacity-70">open ↗</span>
          ) : null}
        </div>
      )}
      <SourceHandles node={node} rankdir={rankdir} handleClassName={appearance.handle} />
    </section>
  );
}
