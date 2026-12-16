import { fileExtension } from '@/features/open-file';
import { detectLanguage, editorLanguageDefinition } from '@/shared/lib/editor-languages';
import { formatBytes } from '@/shared/lib/file-meta';

export function isExternalProjectPath(path: string): boolean {
  const normalized = path.replaceAll('\\', '/').replace(/^\/+/, '');
  return normalized.split('/').includes('node_modules') || normalized.startsWith('..');
}

export function scopeLabelForPath(path: string): string {
  return isExternalProjectPath(path) ? 'Non-Project Files' : 'Project Files';
}

export function fileTypeLabel(path: string): string {
  const language = detectLanguage(path);
  const definition = language ? editorLanguageDefinition(language) : undefined;
  if (definition) {
    return definition.label;
  }
  const ext = fileExtension(path);
  return ext.length > 0 ? ext.toUpperCase() : 'File';
}

export function languageBadge(path: string): string {
  const language = detectLanguage(path);
  const definition = language ? editorLanguageDefinition(language) : undefined;
  if (definition?.badge) {
    return definition.badge;
  }
  return fileTypeLabel(path).slice(0, 4).toUpperCase();
}

export function moduleLabelForPath(path: string): string {
  const normalized = path.replaceAll('\\', '/');
  const marker = 'node_modules/';
  const index = normalized.lastIndexOf(marker);
  if (index === -1) {
    return normalized;
  }
  const rest = normalized.slice(index + marker.length);
  const parts = rest.split('/');
  if (parts[0] === '@types' && parts[1]) {
    const name = parts[1];
    return name.includes('__') ? `@${name.replace('__', '/')}` : name;
  }
  if (parts[0]?.startsWith('@') && parts[1]) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0] ?? normalized;
}

export function formatFileSize(bytes: number): string {
  return formatBytes(bytes);
}

export function gitStatusText(status: string): string {
  switch (status) {
    case 'modified':
      return 'Modified';
    case 'staged':
      return 'Staged';
    case 'added':
      return 'Added';
    case 'untracked':
      return 'Untracked';
    case 'conflicted':
      return 'Conflicted';
    case 'ignored':
      return 'Ignored';
    case 'deleted':
      return 'Deleted';
    case 'renamed':
      return 'Renamed';
    default:
      return status;
  }
}
