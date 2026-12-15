import Editor, { type OnMount } from '@monaco-editor/react';
import { CodeIcon, DownloadIcon, EyeIcon, PencilIcon } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { useState } from 'react';
import type { LspBridgeStatus, LspGap } from '@/features/lsp-bridge';
import { monacoLanguageId } from '@/shared/lib/monaco';
import { FileViewerStatusBar } from '@/shared/ui/file-viewer-status-bar';
import {
  FileViewerToolbar,
  ViewerToolbarButton,
  type ViewerWidthMode,
  ViewerWidthToggle,
} from '@/shared/ui/file-viewer-toolbar';
import { MonacoBoundary } from '@/shared/ui/monaco-boundary';
import type { DocumentPreviewKind, DocumentViewerMode } from '../model/use-document-viewer-mode';
import { CsvFilePreview } from './csv-file-preview';
import { type EditorCursor, EditorStatusBar } from './editor-status-bar';
import { MarkdownFilePreview } from './markdown-file-preview';
import { SvgFilePreview } from './svg-file-preview';

type Monaco = Parameters<OnMount>[1];
interface TextEditorViewProps {
  projectId: string;
  path: string;
  displayPath: string;
  modelPath: string;
  value: string;
  language: string;
  detectedLanguage: string;
  languageOverride: string | null;
  theme: string;
  options: editor.IStandaloneEditorConstructionOptions;
  previewKind: DocumentPreviewKind | null;
  viewerMode: DocumentViewerMode;
  readOnly: boolean;
  dirty: boolean;
  cursor: EditorCursor;
  lspStatus: LspBridgeStatus;
  lspPulse: number;
  lspGap: LspGap | null;
  lspInstalling: boolean;
  beforeMount: (monaco: Monaco) => void;
  onMount: OnMount;
  onChange: (text: string) => void;
  onSelectLanguage: (language: string | null) => void;
  onSelectViewerMode: (mode: DocumentViewerMode) => void;
  onRestartFileServer: () => void;
  onInstallFileServer: () => void;
}
export function TextEditorView({
  projectId,
  path,
  displayPath,
  modelPath,
  value,
  language,
  detectedLanguage,
  languageOverride,
  theme,
  options,
  previewKind,
  viewerMode,
  readOnly,
  dirty,
  cursor,
  lspStatus,
  lspPulse,
  lspGap,
  lspInstalling,
  beforeMount,
  onMount,
  onChange,
  onSelectLanguage,
  onSelectViewerMode,
  onRestartFileServer,
  onInstallFileServer,
}: TextEditorViewProps) {
  const [widthMode, setWidthMode] = useState<ViewerWidthMode>('container');
  const showPreview = previewKind !== null && viewerMode === 'view';
  let toggleIcon = EyeIcon;
  let toggleLabel = 'Preview SVG';
  let toggleTestId = 'svg-mode-toggle';
  if (previewKind === 'markdown') {
    toggleLabel = 'Preview markdown';
    toggleTestId = 'markdown-mode-toggle';
  } else if (previewKind === 'csv') {
    toggleLabel = 'Preview table';
    toggleTestId = 'csv-mode-toggle';
  }
  if (viewerMode === 'view') {
    toggleIcon = readOnly ? CodeIcon : PencilIcon;
    toggleLabel = readOnly ? 'Show source' : 'Edit source';
  }
  const downloadFile = () => {
    let mime = 'image/svg+xml;charset=utf-8';
    if (previewKind === 'markdown') {
      mime = 'text/markdown;charset=utf-8';
    } else if (previewKind === 'csv') {
      mime = 'text/csv;charset=utf-8';
    }
    const url = URL.createObjectURL(new Blob([value], { type: mime }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = path.slice(path.lastIndexOf('/') + 1);
    anchor.click();
    URL.revokeObjectURL(url);
  };
  if (previewKind === 'csv' && showPreview) {
    return (
      <CsvFilePreview
        text={value}
        path={path}
        displayPath={displayPath}
        readOnly={readOnly}
        dirty={dirty}
        onToggleMode={() => onSelectViewerMode('edit')}
      />
    );
  }
  const preview =
    previewKind === 'markdown' ? (
      <MarkdownFilePreview text={value} widthMode={widthMode} />
    ) : (
      <SvgFilePreview text={value} widthMode={widthMode} />
    );
  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-background" data-testid="text-editor">
      {previewKind ? (
        <FileViewerToolbar>
          {showPreview ? (
            <ViewerWidthToggle
              mode={widthMode}
              onToggle={() => setWidthMode(widthMode === 'full' ? 'container' : 'full')}
            />
          ) : null}
          <ViewerToolbarButton
            icon={toggleIcon}
            label={toggleLabel}
            testId={toggleTestId}
            onClick={() => onSelectViewerMode(viewerMode === 'view' ? 'edit' : 'view')}
          />
          <ViewerToolbarButton
            icon={DownloadIcon}
            label="Download"
            testId="viewer-download"
            onClick={downloadFile}
          />
        </FileViewerToolbar>
      ) : null}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {showPreview ? (
          preview
        ) : (
          <MonacoBoundary>
            <Editor
              height="100%"
              path={modelPath}
              language={monacoLanguageId(language)}
              theme={theme}
              value={value}
              loading={null}
              beforeMount={beforeMount}
              onMount={onMount}
              onChange={(next) => onChange(next ?? '')}
              options={options}
            />
          </MonacoBoundary>
        )}
      </div>
      {showPreview ? (
        <FileViewerStatusBar path={displayPath} dirty={dirty}>
          {readOnly ? (
            <span className="px-1" data-testid="editor-readonly">
              Read-only
            </span>
          ) : null}
          <span className="px-1">{previewKind === 'markdown' ? 'Markdown' : 'SVG'}</span>
        </FileViewerStatusBar>
      ) : (
        <EditorStatusBar
          projectId={projectId}
          path={path}
          displayPath={displayPath}
          detectedLanguage={detectedLanguage}
          languageOverride={languageOverride}
          languageId={language}
          lspStatus={lspStatus}
          lspPulse={lspPulse}
          lspGap={lspGap}
          lspInstalling={lspInstalling}
          dirty={dirty}
          cursor={cursor}
          content={value}
          onSelectLanguage={onSelectLanguage}
          readOnly={readOnly}
          onRestartFileServer={onRestartFileServer}
          onInstallFileServer={onInstallFileServer}
        />
      )}
    </div>
  );
}
