import { Editor } from '@monaco-editor/react';
import { DownloadIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { monacoLanguageId } from '@/shared/lib/monaco';
import { decodeTextBytes } from '@/shared/lib/text-encoding';
import { detectLanguage } from '@/shared/lib/tool-code';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import { FileTypeIcon } from '@/shared/ui/icons';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import { Spinner } from '@/shared/ui/spinner';
import { useTheme } from '@/shared/ui/theme-provider';
import { DocumentPreview } from '@/widgets/ide-content/ui/document-preview';
import { PreviewHint } from '@/widgets/ide-content/ui/preview-hint';
import { editorThemeName } from '../model/editor-setup';
import { ImageViewer } from './image-viewer';
import { defineAppThemes } from './monaco-themes';

export type FilePreviewKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'dxf'
  | 'text';

export function FilePreview({
  url,
  name,
  kind,
  path,
  displayPath,
  projectId,
  worktreeId,
}: {
  url: string;
  name: string;
  kind: FilePreviewKind;
  path?: string;
  displayPath: string;
  projectId?: string;
  worktreeId?: string;
}) {
  const filePath = path ?? name;
  if (kind === 'image') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1">
          <ImageViewer url={url} path={filePath} projectId={projectId} worktreeId={worktreeId} />
        </div>
        <FileViewerStatusBar path={displayPath}>
          <span className="px-1">Image</span>
        </FileViewerStatusBar>
      </div>
    );
  }
  if (kind === 'pdf') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <iframe
          title={name}
          src={url}
          className="min-h-0 w-full flex-1 border-0 bg-background"
          data-testid="pdf-preview"
        />
        <FileViewerStatusBar path={displayPath}>
          <span className="px-1">PDF</span>
        </FileViewerStatusBar>
      </div>
    );
  }
  if (kind === 'docx' || kind === 'xlsx') {
    return <DocumentPreview name={filePath} displayPath={displayPath} url={url} />;
  }
  if (kind === 'video') {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <video src={url} controls className="max-h-full max-w-full" data-testid="video-preview">
            <track kind="captions" />
          </video>
        </div>
        <FileViewerStatusBar path={displayPath}>
          <span className="px-1">Video</span>
        </FileViewerStatusBar>
      </div>
    );
  }
  if (kind === 'audio') {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-background">
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <audio src={url} controls className="w-full max-w-md" data-testid="audio-preview">
            <track kind="captions" />
          </audio>
        </div>
        <FileViewerStatusBar path={displayPath}>
          <span className="px-1">Audio</span>
        </FileViewerStatusBar>
      </div>
    );
  }
  if (kind === 'dxf') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <DownloadCard name={name} url={url} />
        <FileViewerStatusBar path={displayPath}>
          <span className="px-1">DXF</span>
        </FileViewerStatusBar>
      </div>
    );
  }
  return <TextBlobPreview url={url} name={name} path={displayPath} />;
}

function TextBlobPreview({ url, name, path }: { url: string; name: string; path: string }) {
  const { theme } = useTheme();
  const [text, setText] = useState<string | null>(null);
  const [binary, setBinary] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setText(null);
    setBinary(false);
    setFailed(false);
    void fetch(url)
      .then((response) => response.arrayBuffer())
      .then((buffer) => {
        const value = decodeTextBytes(buffer);
        if (value.includes('\u0000')) {
          setBinary(true);
          return;
        }
        setText(value);
      })
      .catch(() => setFailed(true));
  }, [url]);
  let body = <PreviewHint text="Could not load file." />;
  if (!failed && binary) {
    body = <PreviewHint text="Binary content cannot be shown as text" />;
  } else if (!failed && text === null) {
    body = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <Spinner className="size-5" />
      </div>
    );
  } else if (!failed && text !== null) {
    body = (
      <MonacoBoundary
        fallback={
          <div className="flex flex-1 items-center justify-center text-muted-foreground">
            <Spinner className="size-5" />
          </div>
        }
      >
        <Editor
          height="100%"
          value={text}
          language={monacoLanguageId(detectLanguage(name) ?? 'plaintext')}
          theme={editorThemeName(theme)}
          options={{ readOnly: true, minimap: { enabled: false } }}
          loading={<Spinner className="size-5 text-muted-foreground" />}
          beforeMount={defineAppThemes}
        />
      </MonacoBoundary>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col">{body}</div>
      <FileViewerStatusBar path={path}>
        <span className="px-1">Text</span>
      </FileViewerStatusBar>
    </div>
  );
}

function DownloadCard({ name, url }: { name: string; url: string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-muted/30 px-8 py-6">
        <FileTypeIcon name={name} size="xl" />
        <div className="max-w-72 truncate text-sm" title={name}>
          {name}
        </div>
        <a
          href={url}
          download={name}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-primary-foreground text-xs transition-opacity hover:opacity-90"
        >
          <DownloadIcon className="size-3.5" />
          Download
        </a>
      </div>
    </div>
  );
}
