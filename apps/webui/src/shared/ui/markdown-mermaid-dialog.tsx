import { CheckIcon, CopyIcon, MaximizeIcon, MinusIcon, PlusIcon } from 'lucide-react';
import {
  TransformComponent,
  TransformWrapper,
  useControls,
  useTransformComponent,
} from 'react-zoom-pan-pinch';
import { cn } from '@/shared/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { useCopyText, useMermaidRender } from '@/shared/ui/markdown-mermaid-render';

const MIN_SCALE = 0.1;
const MAX_SCALE = 8;
const TOOL_BUTTON =
  'inline-flex h-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground';
const ICON_BUTTON = cn(TOOL_BUTTON, 'w-7');
const TOOL_SEPARATOR = 'mx-1 h-4 w-px bg-border';

function MermaidZoomBadge({ onFit }: { onFit: () => void }) {
  const percent = useTransformComponent(({ state }) => Math.round(state.scale * 100));
  return (
    <button
      type="button"
      onClick={onFit}
      title="Fit to view"
      className={cn(TOOL_BUTTON, 'min-w-12 px-1.5 font-mono text-[11px] tabular-nums')}
    >
      {percent}%
    </button>
  );
}

function MermaidDialogToolbar({ chart }: { chart: string }) {
  const { zoomIn, zoomOut, fitToView } = useControls();
  const { copied, copy } = useCopyText(chart);
  const fit = () => {
    void fitToView({ animationTime: 150 });
  };
  return (
    <div
      data-testid="mermaid-dialog-toolbar"
      className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-0.5 rounded-lg bg-background/90 p-0.5 shadow-sm backdrop-blur-sm"
    >
      <button
        type="button"
        title="Zoom out"
        aria-label="Zoom out"
        onClick={() => void zoomOut()}
        className={ICON_BUTTON}
      >
        <MinusIcon className="size-3.5" />
      </button>
      <MermaidZoomBadge onFit={fit} />
      <button
        type="button"
        title="Zoom in"
        aria-label="Zoom in"
        onClick={() => void zoomIn()}
        className={ICON_BUTTON}
      >
        <PlusIcon className="size-3.5" />
      </button>
      <div className={TOOL_SEPARATOR} />
      <button
        type="button"
        title="Fit to view"
        aria-label="Fit to view"
        onClick={fit}
        className={ICON_BUTTON}
      >
        <MaximizeIcon className="size-3.5" />
      </button>
      <div className={TOOL_SEPARATOR} />
      <button
        type="button"
        title={copied ? 'Copied' : 'Copy diagram code'}
        aria-label="Copy diagram code"
        onClick={copy}
        className={cn(TOOL_BUTTON, 'gap-1.5 px-2 text-xs')}
      >
        {copied ? (
          <CheckIcon className="size-3.5 text-status-ok" />
        ) : (
          <CopyIcon className="size-3.5" />
        )}
        <span>{copied ? 'Copied' : 'Copy code'}</span>
      </button>
    </div>
  );
}

function MermaidDialogBody({ chart, source }: { chart: string; source: string }) {
  const { hostRef, failed } = useMermaidRender(source, true);
  if (failed) {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <pre className="overflow-x-auto rounded-md border border-border bg-muted/50 px-2.5 py-2">
          <code className="font-mono text-[12px] text-muted-foreground leading-[1.45]">
            {chart}
          </code>
        </pre>
      </div>
    );
  }
  return (
    <div
      data-testid="mermaid-dialog-canvas"
      className="relative min-h-0 flex-1 overflow-hidden bg-background"
    >
      <TransformWrapper
        fitOnInit
        centerOnInit
        minScale={MIN_SCALE}
        maxScale={MAX_SCALE}
        wheel={{ step: 0.08 }}
        doubleClick={{ mode: 'toggle', step: 0.5 }}
      >
        <TransformComponent
          wrapperStyle={{ width: '100%', height: '100%', cursor: 'grab' }}
          wrapperClass="select-none active:cursor-grabbing"
          contentStyle={{ padding: 24 }}
        >
          <div ref={hostRef} className="markdown-mermaid mermaid-dialog-diagram" />
        </TransformComponent>
        <MermaidDialogToolbar chart={chart} />
      </TransformWrapper>
    </div>
  );
}

export function MarkdownMermaidDialog({
  open,
  onOpenChange,
  chart,
  source,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chart: string;
  source: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="mermaid-dialog"
        className="flex h-[85vh] max-h-[900px] w-[94vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl"
      >
        <DialogTitle className="sr-only">Mermaid diagram</DialogTitle>
        <DialogDescription className="sr-only">
          Zoom, pan, and copy the Mermaid diagram
        </DialogDescription>
        <MermaidDialogBody chart={chart} source={source} />
      </DialogContent>
    </Dialog>
  );
}
