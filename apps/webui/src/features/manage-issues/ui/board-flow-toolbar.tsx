import { Maximize2Icon, RefreshCwIcon, RotateCcwIcon, SlidersHorizontalIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function BoardFlowToolbar({
  refreshing,
  onReload,
  onResetLayout,
  onFitView,
  onTogglePanel,
}: {
  refreshing: boolean;
  onReload: () => void;
  onResetLayout: () => void;
  onFitView: () => void;
  onTogglePanel?: () => void;
}) {
  return (
    <div
      className="flex items-center gap-0.5 rounded-full border bg-background/85 px-1.5 py-1 shadow-md backdrop-blur"
      data-testid="board-flow-toolbar"
      role="toolbar"
      aria-label="Flow canvas actions"
    >
      <Button
        size="sm"
        variant="ghost"
        className="size-7 rounded-full p-0"
        title="Fit the whole flow into the canvas"
        onClick={onFitView}
      >
        <Maximize2Icon aria-hidden="true" className="size-3.5" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="size-7 rounded-full p-0"
        title="Reset column positions to the automatic layout"
        onClick={onResetLayout}
      >
        <RotateCcwIcon aria-hidden="true" className="size-3.5" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="size-7 rounded-full p-0"
        title="Reload the flow projection"
        disabled={refreshing}
        onClick={onReload}
      >
        <RefreshCwIcon
          aria-hidden="true"
          className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'}
        />
      </Button>
      {onTogglePanel ? (
        <Button
          size="sm"
          variant="ghost"
          className="size-7 rounded-full p-0"
          title="Flow details"
          aria-label="Open flow details"
          data-testid="board-flow-panel-open"
          onClick={onTogglePanel}
        >
          <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}
