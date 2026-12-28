import { useState } from 'react';
import { isCsvPath, isHtmlPath, isMarkdownPath, isSvgPath } from '@/features/open-file';

export type DocumentViewerMode = 'edit' | 'view';
export type DocumentPreviewKind = 'markdown' | 'svg' | 'csv' | 'html';

function previewKindOf(path: string | null): DocumentPreviewKind | null {
  if (!path) {
    return null;
  }
  if (isMarkdownPath(path)) {
    return 'markdown';
  }
  if (isSvgPath(path)) {
    return 'svg';
  }
  if (isCsvPath(path)) {
    return 'csv';
  }
  if (isHtmlPath(path)) {
    return 'html';
  }
  return null;
}

export function useDocumentViewerMode(path: string | null, empty = false) {
  const [modes, setModes] = useState<Record<string, DocumentViewerMode>>({});
  const previewKind = previewKindOf(path);
  const fallback = previewKind === 'html' || empty ? 'edit' : 'view';
  const mode: DocumentViewerMode = previewKind && path ? (modes[path] ?? fallback) : 'edit';
  const selectMode = (targetPath: string, next: DocumentViewerMode) => {
    setModes((prev) => ({ ...prev, [targetPath]: next }));
  };
  return { previewKind, mode, selectMode };
}
