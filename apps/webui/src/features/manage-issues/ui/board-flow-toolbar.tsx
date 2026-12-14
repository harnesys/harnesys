import type { BoardFlow } from '@harnesys/contracts';
import { Maximize2Icon, RefreshCwIcon, RotateCcwIcon, SettingsIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';

export function BoardFlowToolbar({
  flow,
  refreshing,
  onReload,
  onResetLayout,
  onFitView,
  onOpenSettings,
}: {
  flow: BoardFlow;
  refreshing: boolean;
  onReload: () => void;
  onResetLayout: () => void;
  onFitView: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div className="flex items-center gap-2 border-b px-3 py-1.5">
      <span className="font-medium text-foreground text-xs">Automation flow</span>
      <span className="rounded bg-muted px-1.5 py-0 font-mono text-[10px] text-muted-foreground">
        {flow.mode}
      </span>
      {flow.warnings.length > 0 ? (
        <span className="rounded bg-amber-500/10 px-1.5 py-0 font-mono text-[10px] text-amber-700 dark:text-amber-400">
          {flow.warnings.length} warning{flow.warnings.length === 1 ? '' : 's'}
        </span>
      ) : (
        <span className="rounded bg-emerald-500/10 px-1.5 py-0 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
          no warnings
        </span>
      )}
      <span className="text-[10px] text-muted-foreground/70">
        Click a column, edge, or rule card to highlight it · drag a column to rearrange
      </span>
      <div className="ml-auto flex items-center gap-0.5">
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          title="Fit the whole flow into the canvas"
          onClick={onFitView}
        >
          <Maximize2Icon aria-hidden="true" className="size-3.5" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          title="Board settings — columns, limits, labels and rules"
          onClick={onOpenSettings}
        >
          <SettingsIcon aria-hidden="true" className="size-3.5" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          title="Reset column positions to the automatic layout"
          onClick={onResetLayout}
        >
          <RotateCcwIcon aria-hidden="true" className="size-3.5" />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="size-6 p-0"
          title="Reload the flow projection"
          disabled={refreshing}
          onClick={onReload}
        >
          <RefreshCwIcon
            aria-hidden="true"
            className={refreshing ? 'size-3.5 animate-spin' : 'size-3.5'}
          />
        </Button>
      </div>
    </div>
  );
}
