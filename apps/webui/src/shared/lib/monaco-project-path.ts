export interface MonacoResourceLike {
  scheme: string;
  authority: string;
  path: string;
}

export function projectPathFromMonacoResource(resource: MonacoResourceLike): string | null {
  if (resource.scheme !== 'file' || resource.authority !== '') {
    return null;
  }
  const raw = resource.path.replace(/^\/+/, '');
  if (!raw) {
    return null;
  }
  if (
    raw.startsWith('Users/') ||
    raw.startsWith('home/') ||
    raw.startsWith('private/') ||
    raw.startsWith('Volumes/') ||
    raw.startsWith('tmp/') ||
    raw.startsWith('var/') ||
    raw.startsWith('etc/') ||
    /^[A-Za-z]:[\\/]/.test(raw)
  ) {
    return null;
  }
  return raw;
}
