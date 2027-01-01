import { AlertTriangleIcon, ChevronDownIcon, ExternalLinkIcon, LockIcon } from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { workflowNodeLabel } from '../model/graph-drill';
import type { WorkflowNodeData } from '../model/graph-types';
import { useWorkflowCanvasActions } from './workflow-canvas-context';
import type { WorkflowNodeAppearance } from './workflow-node-appearance';
import { WorkflowSourceHandles, WorkflowTargetHandle } from './workflow-node-handles';

function nodeBorderClass(errors: number, warnings: number, status: string | undefined): string {
  if (errors > 0 || status === 'failed' || status === 'indeterminate') {
    return 'border-destructive/70';
  }
  if (warnings > 0 || status === 'waiting' || status === 'waiting_capacity') {
    return 'border-amber-500/60';
  }
  return 'border-border';
}

export function WorkflowInlineGroupView({
  data,
  selected,
  appearance,
  errors,
  warnings,
  title,
}: {
  data: WorkflowNodeData;
  selected: boolean;
  appearance: WorkflowNodeAppearance;
  errors: number;
  warnings: number;
  title: string | undefined;
}) {
  const actions = useWorkflowCanvasActions();
  const meta = data.inline;
  const frame = meta?.frame;
  const subflow = meta?.subflow;
  const container = meta?.container;
  if (
    meta === undefined ||
    frame === undefined ||
    (subflow === undefined && container === undefined)
  ) {
    return null;
  }
  const isSubflow = subflow !== undefined;
  const rankdir = data.rankdir ?? 'LR';
  const Icon = appearance.icon;
  const name = isSubflow
    ? (subflow.workflowName ?? workflowNodeLabel(data.node))
    : workflowNodeLabel(data.node);
  const status = data.overlay?.status;
  const childNodeCount = container?.childNodeCount ?? subflow?.childNodeCount ?? 0;
  const branchLabel =
    container?.branchCount !== undefined && container.branchCount > 1
      ? ` · ${container.branchCount} branches`
      : '';
  return (
    <section
      className={cn(
        'relative flex flex-col rounded-xl border border-dashed bg-transparent text-foreground',
        nodeBorderClass(errors, warnings, status),
        selected && 'ring-1 ring-sidebar-ring',
      )}
      style={{ width: frame.width, height: frame.height }}
      title={title}
      data-testid={`workflow-node-${data.node.id}`}
      data-inline-path={meta.path}
      data-inline-group="true"
      data-inline-group-kind={isSubflow ? 'subflow' : 'container'}
      data-node-type={data.node.type}
      data-status={status ?? 'none'}
      data-readonly={meta.readOnly ? 'true' : 'false'}
      aria-label={`${name} (${isSubflow ? 'Subflow' : appearance.label})`}
    >
      <WorkflowTargetHandle
        node={data.node}
        rankdir={rankdir}
        className={appearance.handle}
        topOffset={frame.headerHeight / 2}
      />
      <div
        className="flex h-10 shrink-0 items-center gap-2 rounded-t-xl border-border/70 border-b bg-card/95 px-2.5 shadow-xs backdrop-blur-xs"
        data-testid={`workflow-inline-group-header-${meta.path}`}
      >
        <button
          type="button"
          className="nodrag flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label={`Collapse ${name}`}
          title={isSubflow ? 'Collapse subflow' : 'Collapse container'}
          data-testid={`workflow-inline-collapse-${meta.path}`}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggleInlinePath?.(meta.path);
          }}
        >
          <ChevronDownIcon className="size-3.5" aria-hidden="true" />
        </button>
        <span
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-[6px]',
            appearance.iconWrap,
          )}
        >
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-[12px] leading-4">{name}</p>
          <p className="flex min-w-0 items-center gap-1 truncate font-mono text-[9px] text-muted-foreground leading-3">
            <span>{isSubflow ? 'subflow' : appearance.label.toLowerCase()}</span>
            <span>
              · {childNodeCount} {childNodeCount === 1 ? 'node' : 'nodes'}
              {branchLabel}
            </span>
            {meta.readOnly ? <span>· read-only</span> : null}
          </p>
        </div>
        {meta.readOnly ? (
          <span title="Read-only inline preview" className="flex shrink-0 items-center">
            <LockIcon aria-hidden="true" className="size-3 text-muted-foreground" />
          </span>
        ) : null}
        {errors + warnings > 0 ? (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-0.5 rounded px-1 font-mono text-[9px]',
              errors > 0
                ? 'bg-destructive/10 text-destructive'
                : 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
            )}
          >
            <AlertTriangleIcon aria-hidden="true" className="size-2.5" />
            {errors + warnings}
          </span>
        ) : null}
        {isSubflow && actions.openSubflow !== undefined ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="nodrag h-5 shrink-0 gap-1 px-1.5 text-[10px]"
            data-testid={`workflow-inline-open-${meta.path}`}
            onClick={(event) => {
              event.stopPropagation();
              actions.openSubflow?.(subflow.workflowId, subflow.versionId);
            }}
          >
            <ExternalLinkIcon className="size-3" />
            Open subflow
          </Button>
        ) : null}
      </div>
      <div className="min-h-0 flex-1" data-testid={`workflow-inline-group-body-${meta.path}`} />
      <WorkflowSourceHandles
        node={data.node}
        rankdir={rankdir}
        handleClassName={appearance.handle}
        layout="frame"
      />
    </section>
  );
}
