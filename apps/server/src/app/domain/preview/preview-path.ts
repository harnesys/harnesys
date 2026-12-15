import { PreviewPathInvalidException } from './preview.error.ts';

export function normalizePreviewRelativePath(raw: string): string {
  if (raw.includes('\0')) {
    throw new PreviewPathInvalidException('Preview path contains a null byte');
  }
  const unified = raw.replaceAll('\\', '/');
  if (unified.startsWith('/') || /^[A-Za-z]:/.test(unified)) {
    throw new PreviewPathInvalidException('Preview path must be relative to the project root');
  }
  const segments = unified.split('/').filter((segment) => segment !== '' && segment !== '.');
  for (const segment of segments) {
    if (segment === '..') {
      throw new PreviewPathInvalidException('Preview path must not contain parent segments');
    }
  }
  return segments.join('/');
}

export function isPathWithin(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const separator = root.includes('\\') && !root.includes('/') ? '\\' : '/';
  const prefix = root.endsWith(separator) ? root : `${root}${separator}`;
  return candidate.startsWith(prefix);
}

export function decodePreviewUrlPath(pathname: string): string[] | null {
  const segments: string[] = [];
  for (const raw of pathname.split('/')) {
    if (raw === '') {
      continue;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (decoded.includes('\0') || decoded.includes('/') || decoded.includes('\\')) {
      return null;
    }
    if (decoded.startsWith('.')) {
      return null;
    }
    segments.push(decoded);
  }
  return segments;
}
