import { type CSSProperties, type ReactNode } from 'react';
import type { PreviewSessionView } from '@/shared/api/previews';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import type { PreviewViewportSize } from '@/shared/ui/preview-viewport';
import { Spinner } from '@/shared/ui/spinner';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { resolveExternalDisplayUrl } from '../model/preview-navigation';

const previewCanvasStyle = {
  background:
    'radial-gradient(ellipse 70% 55% at 50% 40%, color-mix(in oklab, var(--live) 6%, transparent), transparent 70%)',
} satisfies CSSProperties;

export function PreviewPane({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="preview-pane">
      {children}
    </div>
  );
}

export function PreviewLoading({ label }: { label: string }) {
  return (
    <PreviewPane>
      <div
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-muted-foreground"
        style={previewCanvasStyle}
      >
        <Spinner className="size-5" />
        <span className="text-sm">{label}</span>
      </div>
    </PreviewPane>
  );
}

export function PreviewFormPane({ children }: { children: ReactNode }) {
  return (
    <PreviewPane>
      <div
        className="flex min-h-0 flex-1 flex-col items-center justify-center p-6"
        style={previewCanvasStyle}
      >
        {children}
      </div>
    </PreviewPane>
  );
}

export function PreviewErrorPane({ text, children }: { text: string; children: ReactNode }) {
  return (
    <PreviewPane>
      <div className="flex min-h-0 flex-1 flex-col" style={previewCanvasStyle}>
        <PreviewHint text={text} />
        <div className="flex shrink-0 justify-center px-4 pb-6">{children}</div>
      </div>
    </PreviewPane>
  );
}

export function PreviewStatusBar({
  session,
  validPort,
  currentPath,
  currentPageUrl,
  viewportSize,
}: {
  session: PreviewSessionView;
  validPort: number | null;
  currentPath: string;
  currentPageUrl: string;
  viewportSize: PreviewViewportSize | null;
}) {
  const isExternalSession = session.kind === 'external';
  const statusPath = isExternalSession
    ? resolveExternalDisplayUrl(session.externalUrl, currentPath) || currentPageUrl
    : currentPageUrl;
  return (
    <FileViewerStatusBar path={statusPath}>
      <span className="px-1">{isExternalSession ? 'Website' : `Port ${validPort}`}</span>
      {viewportSize ? (
        <span className="px-1" data-testid="preview-viewport-dimensions">
          {viewportSize.width}×{viewportSize.height}
        </span>
      ) : null}
      {isExternalSession ? null : <span className="px-1">Dev server</span>}
    </FileViewerStatusBar>
  );
}
