import type { IdeTab } from './ide.store';
import { isValidPreviewPort } from './preview-port';

export interface PreviewTabOptions {
  key?: string;
  port?: number;
  path?: string;
  title?: string;
  url?: string;
}

export function previewTabFromOptions(
  id: string,
  projectId: string,
  options: PreviewTabOptions | undefined,
  normalizePreviewPath: (path: string | undefined) => string,
  normalizePreviewUrl: (url: unknown) => string | undefined,
): IdeTab {
  const previewTitle = options?.title?.trim();
  const rawUrl = options?.url?.trim();
  const previewUrl = normalizePreviewUrl(rawUrl);
  if (rawUrl) {
    return {
      id,
      kind: 'preview',
      projectId,
      ...(previewUrl ? { previewUrl } : {}),
      ...(options?.path !== undefined ? { previewPath: normalizePreviewPath(options.path) } : {}),
      ...(previewTitle ? { previewTitle } : {}),
    };
  }
  return {
    id,
    kind: 'preview',
    projectId,
    previewPath: normalizePreviewPath(options?.path),
    ...(isValidPreviewPort(options?.port) ? { previewPort: options?.port } : {}),
    ...(previewTitle ? { previewTitle } : {}),
  };
}
