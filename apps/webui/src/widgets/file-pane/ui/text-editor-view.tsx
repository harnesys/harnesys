import Editor, { type OnMount } from '@monaco-editor/react';
import { CodeIcon, DownloadIcon, EyeIcon, PencilIcon } from 'lucide-react';
import type { editor } from 'monaco-editor';
import { useState } from 'react';
import type { LspBridgeStatus, LspGap } from '@/features/lsp-bridge';
import type { FileRef } from '@/features/open-file';
import { monacoLanguageId } from '@/shared/lib/editor-languages';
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
import { HtmlFilePreview } from './html-file-preview';
import { MarkdownFilePreview } from './markdown-file-preview';
import { SvgFilePreview } from './svg-file-preview';

type Monaco = Parameters<OnMount>[1];
const PREVIEW_META: Record<
  DocumentPreviewKind,
  { toggleLabel: string; toggleTestId: string; statusLabel: string; mime: string }
> = {
  markdown: {
    toggleLabel: 'Preview markdown',
    toggleTestId: 'markdown-mode-toggle',
    statusLabel: 'Markdown',
    mime: 'text/markdown;charset=utf-8',
  },
  svg: {
    toggleLabel: 'Preview SVG',
    toggleTestId: 'svg-mode-toggle',
    statusLabel: 'SVG',
    mime: 'image/svg+xml;charset=utf-8',
  },
  csv: {
    toggleLabel: 'Preview table',
    toggleTestId: 'csv-mode-toggle',
    statusLabel: 'CSV',
    mime: 'text/csv;charset=utf-8',
  },
  html: {
    toggleLabel: 'Preview HTML',
    toggleTestId: 'html-mode-toggle',
    statusLabel: 'HTML',
    mime: 'text/html;charset=utf-8',
  },
};
interface TextEditorViewProps {
  projectId: string;
  lspSourceId?: string;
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
  previewRef: FileRef | null;
  viewerMode: DocumentViewerMode;
  readOnly: boolean;
  dirty: boolean;
  cursor: EditorCursor;
  lspStatus: LspBridgeStatus;
  lspPulse: number;
  lspStatusHint?: string;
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
  lspSourceId,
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
  previewRef,
  viewerMode,
  readOnly,
  dirty,
  cursor,
  lspStatus,
  lspPulse,
  lspStatusHint,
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
  const previewMeta = previewKind ? PREVIEW_META[previewKind] : null;
  let toggleIcon = EyeIcon;
  let toggleLabel = previewMeta?.toggleLabel ?? 'Preview SVG';
  if (viewerMode === 'view') {
    toggleIcon = readOnly ? CodeIcon : PencilIcon;
    toggleLabel = readOnly ? 'Show source' : 'Edit source';
  }
  const toggleTestId = previewMeta?.toggleTestId ?? 'svg-mode-toggle';
  const downloadFile = () => {
    const mime = previewMeta?.mime ?? 'image/svg+xml;charset=utf-8';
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
  if (previewKind === 'html' && showPreview) {
    return (
      <HtmlFilePreview
        text={value}
        path={path}
        displayPath={displayPath}
        previewRef={previewRef}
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
          <span className="px-1">{previewMeta?.statusLabel ?? 'SVG'}</span>
        </FileViewerStatusBar>
      ) : (
        <EditorStatusBar
          projectId={projectId}
          lspSourceId={lspSourceId}
          path={path}
          displayPath={displayPath}
          detectedLanguage={detectedLanguage}
          languageOverride={languageOverride}
          languageId={language}
          lspStatus={lspStatus}
          lspPulse={lspPulse}
          lspStatusHint={lspStatusHint}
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
