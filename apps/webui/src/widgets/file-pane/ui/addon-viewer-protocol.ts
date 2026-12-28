import { blobContentBackend, type FileRef, fileRefKey } from '@/features/open-file';
import type { AddonViewerView } from '@/shared/api/addon-viewers';
import { orgAddonRouteUrl } from '@/shared/api/addons';
import { apiUrl } from '@/shared/api/client';
import { bytesToBase64 } from '@/shared/api/content';
import {
  loadProjectFileBlob,
  readProjectFileText,
  sourceFileContentQueryKey,
} from '@/shared/api/files';
import { authenticatedFetch } from '@/shared/api/session';

const THEME_VARIABLES = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--border',
  '--input',
  '--muted',
  '--muted-foreground',
  '--primary',
  '--primary-foreground',
  '--accent',
  '--accent-foreground',
  '--ring',
] as const;

export interface ViewerTheme {
  dark: boolean;
  colors: Record<string, string>;
}

export interface ViewerInitMessage {
  type: 'viewer.init';
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
  theme: ViewerTheme;
}

export function buildViewerInitMessage(input: {
  path: string;
  content: string;
  encoding?: 'utf8' | 'base64';
  theme: ViewerTheme;
}): ViewerInitMessage {
  return {
    type: 'viewer.init',
    path: input.path,
    content: input.content,
    ...(input.encoding === 'base64' ? { encoding: 'base64' } : {}),
    theme: input.theme,
  };
}

export function readViewerTheme(): ViewerTheme {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  const colors: Record<string, string> = {};
  for (const name of THEME_VARIABLES) {
    colors[name] = computed.getPropertyValue(name).trim();
  }
  return { dark: root.classList.contains('dark'), colors };
}

export async function loadViewerDocument(orgId: string, viewer: AddonViewerView): Promise<string> {
  const url = apiUrl(orgAddonRouteUrl(orgId, viewer.addonId, viewer.route));
  const response = await authenticatedFetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load viewer document (${String(response.status)})`);
  }
  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('json')) {
    return text;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'string' ? parsed : text;
  } catch {
    return text;
  }
}

export function viewerContentQueryKey(
  isBinary: boolean,
  projectId: string | undefined,
  path: string,
  target: FileRef | undefined,
): readonly unknown[] {
  if (!isBinary) {
    return sourceFileContentQueryKey(projectId ?? '', path);
  }
  if (target !== undefined) {
    return ['addon-viewer-binary', fileRefKey(target)] as const;
  }
  return ['addon-viewer-binary', projectId ?? '', path] as const;
}

export async function loadViewerFileContent(
  isBinary: boolean,
  projectId: string | undefined,
  path: string,
  target: FileRef | undefined,
): Promise<string> {
  if (!isBinary) {
    return readProjectFileText(projectId ?? '', path);
  }
  const blob =
    target !== undefined
      ? await blobContentBackend(target).load()
      : await loadProjectFileBlob(projectId ?? '', path);
  const buffer = await blob.arrayBuffer();
  return bytesToBase64(new Uint8Array(buffer));
}
