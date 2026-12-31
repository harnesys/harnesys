import { useViewport } from '@xyflow/react';
import { CrosshairIcon, Maximize2Icon, MinusIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { workflowStepStatusVisual } from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';
import { StatusDot } from '@/shared/ui/status-dot';
import { type RunActiveNode, runActiveNodePrefix } from '../model/run-active-node';

export interface RunGraphToolbarProps {
  activeNode: RunActiveNode | null;
  activeNodeLabel: string | null;
  ready: boolean;
  onFit: () => void;
  onFocusActive: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

export function RunGraphToolbar({
  activeNode,
  activeNodeLabel,
  ready,
  onFit,
  onFocusActive,
  onZoomIn,
  onZoomOut,
}: RunGraphToolbarProps) {
  const { zoom } = useViewport();
  const percent = Math.round(zoom * 100);
  const visual =
    activeNode?.status === undefined ? undefined : workflowStepStatusVisual(activeNode.status);
  const tone = visual?.tone ?? 'idle';
  const prefix = activeNode === null ? 'Active' : runActiveNodePrefix(activeNode);
  const label =
    activeNode === null ? 'No active node' : `${prefix}: ${activeNodeLabel ?? activeNode.nodeId}`;
  return (
    <div
      className="nodrag nopan nowheel pointer-events-auto absolute bottom-2 left-1/2 z-10 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 rounded-lg border border-border/80 bg-popover/95 px-1 py-0.5 text-muted-foreground shadow-md backdrop-blur-sm"
      data-testid="run-graph-toolbar"
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="max-w-[240px] text-muted-foreground"
        disabled={!ready || activeNode === null}
        data-testid="run-active-node"
        data-active-node-id={activeNode?.nodeId ?? ''}
        data-active-kind={activeNode?.kind ?? 'none'}
        data-status={activeNode?.status ?? 'none'}
        aria-label={activeNode === null ? 'No active node' : `${label}. Center on active node`}
        title="Center on active node"
        onClick={onFocusActive}
      >
        <StatusDot tone={tone} label={visual?.label ?? 'Start'} />
        <span className="truncate" data-testid="run-active-node-label">
          {label}
        </span>
      </Button>
      <ToolbarDivider />
      <ToolbarIcon
        label="Zoom out"
        testId="run-graph-zoom-out"
        disabled={!ready}
        onClick={onZoomOut}
      >
        <MinusIcon />
      </ToolbarIcon>
      <span
        className="min-w-9 px-0.5 text-center font-mono text-[10px] tabular-nums"
        data-testid="run-graph-zoom-level"
        title={`Zoom ${percent}%`}
      >
        {percent}%
      </span>
      <ToolbarIcon label="Zoom in" testId="run-graph-zoom-in" disabled={!ready} onClick={onZoomIn}>
        <PlusIcon />
      </ToolbarIcon>
      <ToolbarIcon
        label="Fit graph to readable view"
        testId="run-graph-fit-view"
        disabled={!ready}
        onClick={onFit}
      >
        <Maximize2Icon />
      </ToolbarIcon>
      <ToolbarDivider />
      <ToolbarIcon
        label="Center on active node"
        testId="run-graph-focus-active"
        disabled={!ready || activeNode === null}
        onClick={onFocusActive}
      >
        <CrosshairIcon />
      </ToolbarIcon>
    </div>
  );
}

function ToolbarDivider() {
  return <span className="mx-0.5 h-4 w-px bg-border" aria-hidden="true" />;
}

function ToolbarIcon({
  label,
  testId,
  disabled,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground"
      aria-label={label}
      title={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
