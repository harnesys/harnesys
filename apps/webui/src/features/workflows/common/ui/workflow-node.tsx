import { type NodeProps } from '@xyflow/react';
import { AlertTriangleIcon, ChevronDownIcon, ExternalLinkIcon, LockIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  isWorkflowBodyContainer,
  isWorkflowContainer,
  workflowContainerSubflowCount,
  workflowContainerSummary,
  workflowNodeLabel,
} from '../model/graph-drill';
import type {
  WorkflowCanvasNode,
  WorkflowNodeData,
  WorkflowNodeIssue,
  WorkflowNodeOverlay,
} from '../model/graph-types';
import { formatWorkflowDuration, workflowStepStatusVisual } from '../model/step-status';
import { useWorkflowCanvasActions } from './workflow-canvas-context';
import { WorkflowInlineGroupView } from './workflow-inline-group';
import { workflowNodeAppearance } from './workflow-node-appearance';
import { WorkflowNodeDecisionSummary } from './workflow-node-decision-summary';
import { WorkflowSourceHandles, WorkflowTargetHandle } from './workflow-node-handles';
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
  if (status === 'running') {
    return 'border-live';
  }
  if (status === 'ok') {
    return 'border-status-ok/50';
  }
  return 'border-border';
}

function nodeStatusRingClass(
  running: boolean,
  waiting: boolean,
  failed: boolean,
  active: boolean,
  status: string | undefined,
): string {
  if (running) {
    return 'border-live ring-2 ring-live/40 shadow-md shadow-live/10';
  }
  if (waiting) {
    return 'border-amber-500/80 ring-2 ring-amber-500/30';
  }
  if (failed) {
    return 'border-destructive/80 ring-2 ring-destructive/30';
  }
  if (active && status === 'ok') {
    return 'border-status-ok/70 ring-2 ring-status-ok/25';
  }
  return '';
}

function statusToneTextClass(tone: string): string {
  if (tone === 'live') {
    return 'text-live';
  }
  if (tone === 'wait' || tone === 'warn') {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (tone === 'danger') {
    return 'text-destructive';
  }
  if (tone === 'ok') {
    return 'text-status-ok';
  }
  if (tone === 'info') {
    return 'text-status-info';
  }
  return 'text-muted-foreground';
}

function statusToneRowClass(tone: string): string {
  if (tone === 'live') {
    return 'bg-live/10';
  }
  if (tone === 'wait' || tone === 'warn') {
    return 'bg-amber-500/10';
  }
  if (tone === 'danger') {
    return 'bg-destructive/5';
  }
  if (tone === 'ok') {
    return 'bg-status-ok/5';
  }
  return '';
}

function NodeStatusRow({ overlay }: { overlay: WorkflowNodeOverlay | undefined }) {
  if (overlay?.status === undefined) {
    return null;
  }
  const visual = workflowStepStatusVisual(overlay.status);
  const showDuration = overlay.durationMs !== undefined && overlay.durationMs !== null;
  return (
    <div
      className={cn(
        'flex min-w-0 items-center gap-1.5 px-2.5 pb-1.5 text-[10px] leading-3',
        statusToneRowClass(visual.tone),
      )}
    >
      <StatusDot tone={visual.tone} label={visual.label} />
      <span className={cn('min-w-0 truncate font-medium', statusToneTextClass(visual.tone))}>
        {visual.label}
      </span>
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

function InlineOpenButton({
  path,
  workflowName,
  workflowId,
  versionId,
}: {
  path: string;
  workflowName: string;
  workflowId: string;
  versionId: string | undefined;
}) {
  const actions = useWorkflowCanvasActions();
  if (actions.openSubflow === undefined) {
    return null;
  }
  return (
    <button
      type="button"
      className="nodrag inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      aria-label={`Open ${workflowName}`}
      title="Open subflow"
      data-testid={`workflow-inline-open-${path}`}
      onClick={(event) => {
        event.stopPropagation();
        actions.openSubflow?.(workflowId, versionId);
      }}
    >
      <ExternalLinkIcon className="size-2.5" aria-hidden="true" />
    </button>
  );
}

function InlineSubflowSummary({ data }: { data: WorkflowNodeData }) {
  const actions = useWorkflowCanvasActions();
  const meta = data.inline;
  const subflow = meta?.subflow;
  if (meta === undefined || subflow === undefined || subflow.state === 'expanded') {
    return null;
  }
  const name = subflow.workflowName ?? workflowNodeLabel(data.node);
  if (subflow.state === 'collapsed') {
    return (
      <div className="flex items-center gap-1 border-border/50 border-t px-2.5 py-1 text-[9px] text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">
          {name} · {subflow.childNodeCount ?? 0} nodes
        </span>
        <InlineOpenButton
          path={meta.path}
          workflowName={name}
          workflowId={subflow.workflowId}
          versionId={subflow.versionId}
        />
        <button
          type="button"
          className="nodrag inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[9px] text-foreground/80 transition-colors hover:bg-muted"
          data-testid={`workflow-inline-expand-${meta.path}`}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggleInlineSubflow?.(meta.path);
          }}
        >
          <ChevronDownIcon className="size-2.5" aria-hidden="true" />
          Expand
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-1 border-amber-500/40 border-t bg-amber-500/5 px-2.5 py-1.5 text-[9px] text-amber-700 leading-snug dark:text-amber-400">
      <AlertTriangleIcon className="mt-px size-2.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{subflow.message ?? 'Subflow unavailable'}</span>
      {subflow.availability === 'missing' ? null : (
        <InlineOpenButton
          path={meta.path}
          workflowName={name}
          workflowId={subflow.workflowId}
          versionId={subflow.versionId}
        />
      )}
    </div>
  );
}

export function WorkflowNodeView({ data, selected }: NodeProps<WorkflowCanvasNode>) {
  const { node, overlay, issues } = data;
  const rankdir = data.rankdir ?? 'LR';
  const appearance = workflowNodeAppearance(node.type);
  const Icon = appearance.icon;
  const { errors, warnings } = issueCounts(issues);
  const title = nodeTitle(issues, overlay?.errorMessage ?? overlay?.lockedReason);
  if (data.inline?.subflow?.state === 'expanded' && data.inline.frame !== undefined) {
    return (
      <WorkflowInlineGroupView
        data={data}
        selected={selected === true}
        appearance={appearance}
        errors={errors}
        warnings={warnings}
        title={title}
      />
    );
  }
  let lockIndicator: ReactNode = null;
  if (data.readOnly === true) {
    lockIndicator = (
      <span
        title="Read-only inline preview"
        className="mt-0.5 flex shrink-0 items-center"
        data-testid={`workflow-node-readonly-${node.id}`}
      >
        <LockIcon aria-hidden="true" className="size-3 text-muted-foreground/80" />
      </span>
    );
  } else if (overlay?.locked === true) {
    lockIndicator = (
      <LockIcon
        aria-hidden="true"
        className="mt-0.5 size-3 shrink-0 text-muted-foreground"
        data-testid={`workflow-node-lock-${node.id}`}
      />
    );
  }
  const containerSummary = isWorkflowContainer(node) ? workflowContainerSummary(node) : undefined;
  const nestedSubflows = isWorkflowBodyContainer(node) ? workflowContainerSubflowCount(node) : 0;
  const running = overlay?.status === 'running';
  const waiting = overlay?.status === 'waiting' || overlay?.status === 'waiting_capacity';
  const failed = overlay?.status === 'failed' || overlay?.status === 'indeterminate';
  const active = data.active === true;
  const overlayVisual =
    overlay?.status === undefined ? undefined : workflowStepStatusVisual(overlay.status);
  const statusRingClass = nodeStatusRingClass(running, waiting, failed, active, overlay?.status);
  return (
    <section
      className={cn(
        'relative flex flex-col overflow-hidden rounded-lg border bg-card text-foreground shadow-xs',
        isWorkflowContainer(node) ? 'w-[268px]' : 'w-60',
        nodeBorderClass(errors, warnings, overlay?.status),
        statusRingClass,
        selected && 'ring-2 ring-sidebar-ring',
        overlay?.locked === true && 'opacity-80',
      )}
      title={title}
      data-testid={`workflow-node-${node.id}`}
      data-inline-path={data.inline?.path}
      data-node-type={node.type}
      data-status={overlay?.status ?? 'none'}
      data-active={active ? 'true' : undefined}
      data-readonly={data.readOnly === true ? 'true' : 'false'}
      data-dimmed={data.dimmed === true ? 'true' : 'false'}
      aria-label={`${workflowNodeLabel(node)} (${appearance.label}${overlayVisual === undefined ? '' : `, ${overlayVisual.label}`})`}
    >
      {running ? (
        <span
          aria-hidden="true"
          className="workflow-node-live-ring pointer-events-none absolute inset-0 rounded-lg border-2 border-live"
          data-testid={`workflow-node-live-ring-${node.id}`}
        />
      ) : null}
      <WorkflowTargetHandle node={node} rankdir={rankdir} className={appearance.handle} />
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
        {lockIndicator}
        <NodeIssuesBadge nodeId={node.id} errors={errors} warnings={warnings} />
      </div>
      <WorkflowNodeDecisionSummary node={node} />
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
          {nestedSubflows > 0 ? (
            <span
              className="rounded bg-sidebar-ring/15 px-1 font-mono text-[9px] text-sidebar-ring"
              title={`Contains ${nestedSubflows} subflow${nestedSubflows === 1 ? '' : 's'} — open the container to view`}
              data-testid={`workflow-node-nested-subflows-${node.id}`}
            >
              {nestedSubflows} subflow{nestedSubflows === 1 ? '' : 's'}
            </span>
          ) : null}
          {data.drillable === true ? (
            <span className="ml-auto font-mono text-[9px] opacity-70">open ↗</span>
          ) : null}
        </div>
      )}
      <InlineSubflowSummary data={data} />
      <WorkflowSourceHandles node={node} rankdir={rankdir} handleClassName={appearance.handle} />
    </section>
  );
}
