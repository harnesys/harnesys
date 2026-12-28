import { CheckIcon, CopyIcon, Maximize2Icon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { MarkdownMermaidDialog } from '@/shared/ui/markdown-mermaid-dialog';
import {
  sanitizeMermaidSource,
  useCopyText,
  useMermaidRender,
} from '@/shared/ui/markdown-mermaid-render';

interface MarkdownMermaidProps {
  chart: string;
}

export function MarkdownMermaid({ chart }: MarkdownMermaidProps) {
  const source = sanitizeMermaidSource(chart);
  const { hostRef, failed } = useMermaidRender(source);
  const { copied, copy } = useCopyText(chart);
  const [open, setOpen] = useState(false);
  const openDialog = () => setOpen(true);
  if (failed) {
    return (
      <pre className="overflow-x-auto rounded-md border border-border bg-muted/50 px-2.5 py-2">
        <code className="font-mono text-[12px] text-muted-foreground leading-[1.45]">{chart}</code>
      </pre>
    );
  }
  return (
    <>
      <div className="group relative" data-testid="markdown-mermaid">
        <div
          ref={hostRef}
          className="markdown-mermaid cursor-zoom-in"
          role="button"
          tabIndex={0}
          aria-label="Open diagram enlarged"
          onClick={openDialog}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openDialog();
            }
          }}
        />
        <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 rounded-md bg-background/85 p-0.5 opacity-0 shadow-sm backdrop-blur-sm transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={copy}
            title={copied ? 'Copied' : 'Copy diagram code'}
            aria-label="Copy diagram code"
          >
            {copied ? (
              <CheckIcon className="size-3 text-status-ok" />
            ) : (
              <CopyIcon className="size-3" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={openDialog}
            title="Open diagram enlarged"
            aria-label="Open diagram enlarged"
          >
            <Maximize2Icon className="size-3" />
          </Button>
        </div>
      </div>
      {open ? (
        <MarkdownMermaidDialog open={open} onOpenChange={setOpen} chart={chart} source={source} />
      ) : null}
    </>
  );
}
