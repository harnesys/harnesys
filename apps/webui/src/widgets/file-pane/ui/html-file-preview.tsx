import { CodeIcon, DownloadIcon, PencilIcon } from 'lucide-react';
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
  widthMode,
  readOnly,
  dirty,
  onToggleWidth,
  onToggleMode,
}: {
  text: string;
  path: string;
  displayPath: string;
  widthMode: ViewerWidthMode;
  readOnly: boolean;
  dirty: boolean;
  onToggleWidth: () => void;
  onToggleMode: () => void;
}) {
  const downloadFile = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.slice(path.lastIndexOf('/') + 1);
    anchor.click();
    URL.revokeObjectURL(url);
  };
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
          <iframe
            className="min-h-0 w-full flex-1 border-0 bg-white"
            data-testid="html-preview-frame"
            sandbox="allow-scripts allow-forms allow-modals allow-popups"
            srcDoc={text}
            title={displayPath}
          />
        </div>
      </div>
      <FileViewerStatusBar path={displayPath} dirty={dirty}>
        <span className="px-1">HTML</span>
      </FileViewerStatusBar>
    </div>
  );
}
