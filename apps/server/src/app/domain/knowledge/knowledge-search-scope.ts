export function normalizeKnowledgeSearchDir(dir: string | undefined): string | undefined {
  const normalized = (dir ?? '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
  if (normalized === '' || normalized === '.') {
    return undefined;
  }
  return normalized;
}

export function knowledgeSearchDirPrefix(dir: string | undefined): string | undefined {
  const normalized = normalizeKnowledgeSearchDir(dir);
  return normalized === undefined ? undefined : `${normalized}/`;
}

export function uriUnderKnowledgeDir(uri: string | undefined, dir: string | undefined): boolean {
  const prefix = knowledgeSearchDirPrefix(dir);
  if (prefix === undefined) {
    return true;
  }
  return uri?.startsWith(prefix) ?? false;
}
