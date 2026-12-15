import { CheckIcon, CopyIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';

export function FileViewerStatusBar({
  path,
  dirty,
  children,
}: {
  path: string;
  dirty?: boolean;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {}
  };
  return (
    <footer
      className="flex h-6 shrink-0 select-none items-center gap-1 overflow-x-auto border-border/60 border-t bg-muted/30 px-2 text-[11px] text-muted-foreground [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      data-testid="file-viewer-status-bar"
    >
      {dirty ? (
        <span title="Unsaved changes" className="size-1.5 shrink-0 rounded-full bg-live" />
      ) : null}
      <button
        type="button"
        onClick={copyPath}
        title={`${path} — click to copy`}
        data-testid="editor-path-copy"
        className="group/path flex shrink-0 items-center gap-1 whitespace-nowrap px-1 hover:text-foreground"
      >
        <span>{path}</span>
        {copied ? (
          <CheckIcon className="size-3 shrink-0 text-status-ok" />
        ) : (
          <CopyIcon className="size-3 shrink-0 opacity-0 group-hover/path:opacity-70" />
        )}
      </button>
      {children ? <span className="ml-auto flex shrink-0 items-center">{children}</span> : null}
    </footer>
  );
}
