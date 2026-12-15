import { useQuery } from '@tanstack/react-query';
import { CodeIcon, DownloadIcon, Loader2Icon, PencilIcon, RotateCwIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { type FileRef, fileRefPath } from '@/features/open-file';
import { createStaticPreview } from '@/shared/api/previews';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import {
  FileViewerToolbar,
  ViewerToolbarButton,
  type ViewerWidthMode,
  ViewerWidthToggle,
} from '@/shared/ui/file-viewer-toolbar';

export function HtmlFilePreview({
  text,
  path,
  displayPath,
  previewRef,
  widthMode,
  readOnly,
  dirty,
  onToggleWidth,
  onToggleMode,
}: {
  text: string;
  path: string;
  displayPath: string;
  previewRef: FileRef | null;
  widthMode: ViewerWidthMode;
  readOnly: boolean;
  dirty: boolean;
  onToggleWidth: () => void;
  onToggleMode: () => void;
}) {
  const orgId = useOrgId();
  const [frameKey, setFrameKey] = useState(0);
  const projectRef = previewRef?.source === 'project' ? previewRef : null;
  const sourceId = projectRef?.projectId ?? '';
  const projectPath = projectRef ? fileRefPath(projectRef) : '';
  const worktreeId = projectRef?.worktreeId;
  const isProject = projectRef !== null;
  const useSession = Boolean(orgId && isProject && !dirty);
  const sessionQuery = useQuery({
    queryKey: ['preview-static', orgId, sourceId, projectPath, worktreeId ?? ''],
    queryFn: () => {
      if (!orgId) {
        throw new Error('Active organization is required');
      }
      return createStaticPreview(orgId, {
        sourceId,
        path: projectPath,
        ...(worktreeId ? { worktreeId } : {}),
      });
    },
    enabled: useSession,
    retry: 0,
    staleTime: 60_000,
  });
  const downloadFile = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.slice(path.lastIndexOf('/') + 1);
    anchor.click();
    URL.revokeObjectURL(url);
  };
  let frame: ReactNode;
  if (useSession && sessionQuery.isPending) {
    frame = (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-white text-muted-foreground">
        <Loader2Icon className="size-5 animate-spin" />
      </div>
    );
  } else if (!useSession || sessionQuery.isError || !sessionQuery.data) {
    frame = (
      <iframe
        key={frameKey}
        className="min-h-0 w-full flex-1 border-0 bg-white"
        data-testid="html-preview-frame"
        sandbox="allow-scripts allow-forms allow-modals allow-popups"
        srcDoc={text}
        title={displayPath}
      />
    );
  } else {
    frame = (
      <iframe
        key={frameKey}
        className="min-h-0 w-full flex-1 border-0 bg-white"
        data-testid="html-preview-frame"
        sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-same-origin"
        src={sessionQuery.data.url}
        title={displayPath}
      />
    );
  }
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col bg-muted/20"
      data-testid="html-file-preview"
    >
      <FileViewerToolbar>
        <ViewerWidthToggle mode={widthMode} onToggle={onToggleWidth} />
        <ViewerToolbarButton
          icon={readOnly ? CodeIcon : PencilIcon}
          label={readOnly ? 'Show source' : 'Edit source'}
          testId="html-mode-toggle"
          onClick={onToggleMode}
        />
        <ViewerToolbarButton
          icon={RotateCwIcon}
          label="Reload preview"
          testId="html-reload"
          onClick={() => setFrameKey((key) => key + 1)}
        />
        <ViewerToolbarButton
          icon={DownloadIcon}
          label="Download"
          testId="html-download"
          onClick={downloadFile}
        />
      </FileViewerToolbar>
      <div className="flex min-h-0 flex-1 flex-col p-4">
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-white shadow-sm',
            widthMode === 'container' && 'mx-auto w-full max-w-6xl',
          )}
        >
          {frame}
        </div>
      </div>
      <FileViewerStatusBar path={displayPath} dirty={dirty}>
        <span className="px-1">HTML</span>
      </FileViewerStatusBar>
    </div>
  );
}
