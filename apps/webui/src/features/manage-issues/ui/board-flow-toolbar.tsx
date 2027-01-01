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
      className="scrollbar-none pointer-events-auto absolute bottom-2 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-lg border border-border/80 bg-popover/95 px-1 py-0.5 shadow-md backdrop-blur-sm"
      data-testid="board-flow-toolbar"
      role="toolbar"
      aria-label="Flow canvas actions"
    >
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="text-muted-foreground"
        title="Fit the whole flow into the canvas"
        onClick={onFitView}
      >
        Fit
      </Button>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="text-muted-foreground"
        title="Reset column positions to the automatic layout"
        onClick={onResetLayout}
      >
        Auto layout
      </Button>
      <ToolbarDivider />
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="text-muted-foreground"
        title="Reload the flow projection"
        disabled={refreshing}
        onClick={onReload}
      >
        Reload
      </Button>
      {onTogglePanel ? (
        <>
          <ToolbarDivider />
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground"
            title="Flow details"
            aria-label="Open flow details"
            data-testid="board-flow-panel-open"
            onClick={onTogglePanel}
          >
            Details
          </Button>
        </>
      ) : null}
    </div>
  );
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />;
}
