import type { EvalTrialArtifactView } from '@harnesys/contracts';

export interface ManifestFileEntry {
  path: string;
  sha256: string;
  sizeBytes: number;
  executable: boolean;
}

export interface ManifestChange {
  path: string;
  leftSha: string;
  rightSha: string;
}

export interface ArtifactComparison {
  added: ManifestFileEntry[];
  removed: ManifestFileEntry[];
  changed: ManifestChange[];
  unchangedCount: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseManifestEntry(value: unknown): ManifestFileEntry | null {
  if (!isRecord(value)) {
    return null;
  }
  const { path, sha256, sizeBytes, executable } = value;
  if (typeof path !== 'string' || typeof sha256 !== 'string' || typeof sizeBytes !== 'number') {
    return null;
  }
  return {
    path,
    sha256,
    sizeBytes,
    executable: executable === true,
  };
}

export function parseManifestFiles(contentText: string | null): ManifestFileEntry[] {
  if (contentText === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(contentText);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const entries: ManifestFileEntry[] = [];
    for (const item of parsed) {
      const entry = parseManifestEntry(item);
      if (entry) {
        entries.push(entry);
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function manifestOf(artifacts: readonly EvalTrialArtifactView[]): ManifestFileEntry[] {
  const manifest = artifacts.find((artifact) => artifact.kind === 'manifest');
  return manifest ? parseManifestFiles(manifest.contentText) : [];
}

export function patchOf(artifacts: readonly EvalTrialArtifactView[]) {
  return artifacts.find((artifact) => artifact.kind === 'patch') ?? null;
}

export function fileArtifactsOf(artifacts: readonly EvalTrialArtifactView[]) {
  return artifacts.filter((artifact) => artifact.kind === 'file');
}

export function compareManifests(
  left: readonly ManifestFileEntry[],
  right: readonly ManifestFileEntry[],
): ArtifactComparison {
  const leftByPath = new Map(left.map((entry) => [entry.path, entry]));
  const rightByPath = new Map(right.map((entry) => [entry.path, entry]));
  const added: ManifestFileEntry[] = [];
  const removed: ManifestFileEntry[] = [];
  const changed: ManifestChange[] = [];
  let unchangedCount = 0;
  for (const [path, entry] of leftByPath) {
    const other = rightByPath.get(path);
    if (!other) {
      removed.push(entry);
      continue;
    }
    if (other.sha256 !== entry.sha256) {
      changed.push({ path, leftSha: entry.sha256, rightSha: other.sha256 });
      continue;
    }
    unchangedCount += 1;
  }
  for (const [path, entry] of rightByPath) {
    if (!leftByPath.has(path)) {
      added.push(entry);
    }
  }
  added.sort((a, b) => a.path.localeCompare(b.path));
  removed.sort((a, b) => a.path.localeCompare(b.path));
  changed.sort((a, b) => a.path.localeCompare(b.path));
  return { added, removed, changed, unchangedCount };
}

export function shortSha(sha256: string): string {
  return sha256.length > 12 ? sha256.slice(0, 12) : sha256;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
