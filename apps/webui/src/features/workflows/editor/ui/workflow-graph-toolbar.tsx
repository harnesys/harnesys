import { Redo2Icon, Undo2Icon } from 'lucide-react';
import type { WorkflowRankdir } from '@/features/workflows/common';
import { Button } from '@/shared/ui/button';

export interface WorkflowGraphViewToolbarProps {
  mode: 'canvas' | 'json';
  onModeChange: (mode: 'canvas' | 'json') => void;
  rankdir: WorkflowRankdir;
  onRankdirChange: (rankdir: WorkflowRankdir) => void;
  onAutoLayout: () => void;
  onFit?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  readOnly: boolean;
}

export function WorkflowGraphViewToolbar({
  mode,
  onModeChange,
  rankdir,
  onRankdirChange,
  onAutoLayout,
  onFit,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  readOnly,
}: WorkflowGraphViewToolbarProps) {
  return (
    <div
      className="scrollbar-none pointer-events-auto absolute bottom-2 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto rounded-lg border border-border/80 bg-popover/95 px-1 py-0.5 shadow-md backdrop-blur-sm"
      data-testid="workflow-view-toolbar"
    >
      {mode === 'canvas' ? (
        <>
          {onUndo === undefined && onRedo === undefined ? null : (
            <>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="text-muted-foreground"
                aria-label="Undo"
                title="Undo (⌘Z)"
                disabled={readOnly || !canUndo}
                onClick={onUndo}
                data-testid="workflow-undo"
              >
                <Undo2Icon />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                className="text-muted-foreground"
                aria-label="Redo"
                title="Redo (⇧⌘Z)"
                disabled={readOnly || !canRedo}
                onClick={onRedo}
                data-testid="workflow-redo"
              >
                <Redo2Icon />
              </Button>
              <ToolbarDivider />
            </>
          )}
          {onFit === undefined ? null : (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              onClick={onFit}
              data-testid="workflow-fit-view"
            >
              Fit
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-muted-foreground"
            onClick={onAutoLayout}
            disabled={readOnly}
            data-testid="workflow-auto-layout"
          >
            Auto layout
          </Button>
          <ToolbarDivider />
          <Button
            type="button"
            size="xs"
            variant={rankdir === 'LR' ? 'secondary' : 'ghost'}
            className="text-muted-foreground"
            aria-pressed={rankdir === 'LR'}
            onClick={() => onRankdirChange('LR')}
          >
            LR
          </Button>
          <Button
            type="button"
            size="xs"
            variant={rankdir === 'TB' ? 'secondary' : 'ghost'}
            className="text-muted-foreground"
            aria-pressed={rankdir === 'TB'}
            onClick={() => onRankdirChange('TB')}
          >
            TB
          </Button>
          <ToolbarDivider />
        </>
      ) : null}
      <Button
        type="button"
        size="xs"
        variant={mode === 'canvas' ? 'secondary' : 'ghost'}
        className="text-muted-foreground"
        aria-pressed={mode === 'canvas'}
        onClick={() => onModeChange('canvas')}
        data-testid="workflow-mode-canvas"
      >
        Canvas
      </Button>
      <Button
        type="button"
        size="xs"
        variant={mode === 'json' ? 'secondary' : 'ghost'}
        className="text-muted-foreground"
        aria-pressed={mode === 'json'}
        onClick={() => onModeChange('json')}
        data-testid="workflow-mode-json"
      >
        JSON
      </Button>
    </div>
  );
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-border" />;
}
