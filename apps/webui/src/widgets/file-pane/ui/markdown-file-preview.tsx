import { cn } from '@/shared/lib/utils';
import type { ViewerWidthMode } from '@/shared/ui/file-viewer-toolbar';
import { Markdown } from '@/shared/ui/markdown';
import { ScrollArea } from '@/shared/ui/scroll-area';
export function MarkdownFilePreview({
  text,
  widthMode,
}: {
  text: string;
  widthMode: ViewerWidthMode;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1" data-testid="markdown-file-preview">
      <div className={cn('mx-auto px-6 py-6', widthMode === 'container' && 'max-w-3xl')}>
        <Markdown text={text} className="px-0 opacity-80" />
      </div>
    </ScrollArea>
  );
}
