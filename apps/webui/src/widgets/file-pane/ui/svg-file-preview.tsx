import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import type { ViewerWidthMode } from '@/shared/ui/file-viewer-toolbar';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';

export function SvgFilePreview({ text, widthMode }: { text: string; widthMode: ViewerWidthMode }) {
  const [failedText, setFailedText] = useState<string | null>(null);
  if (failedText === text) {
    return <PreviewHint text="Could not render SVG." />;
  }
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-auto bg-muted/20 p-6"
      data-testid="svg-file-preview"
    >
      <div className={cn('w-full', widthMode === 'container' && 'mx-auto max-w-3xl')}>
        <img
          alt="SVG preview"
          className="block h-auto max-w-full"
          onError={() => setFailedText(text)}
          src={src}
        />
      </div>
    </div>
  );
}
