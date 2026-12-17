import {
  EVAL_MAX_DIAGNOSIS_PATCH_CHARS,
  type EvalArtifactDiff,
  type EvalArtifactManifestChange,
  type EvalArtifactManifestEntry,
  type EvalArtifactPatchSummary,
  EvalRelativePathSchema,
  EvalSha256Schema,
  type EvalTrialArtifact,
} from '@harnesys/contracts';

interface ManifestEntryJson {
  path: string;
  sha256: string;
  sizeBytes: number;
  executable?: boolean;
}

function parseManifestFileList(contentText: string | null): EvalArtifactManifestEntry[] {
  if (contentText === null) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(contentText);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  const entries: EvalArtifactManifestEntry[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const candidate = item as Partial<ManifestEntryJson>;
    const path = EvalRelativePathSchema.safeParse(candidate.path);
    const sha256 = EvalSha256Schema.safeParse(candidate.sha256);
    if (
      !path.success ||
      !sha256.success ||
      typeof candidate.sizeBytes !== 'number' ||
      !Number.isSafeInteger(candidate.sizeBytes) ||
      candidate.sizeBytes < 0
    ) {
      continue;
    }
    entries.push({
      path: path.data,
      sha256: sha256.data,
      sizeBytes: candidate.sizeBytes,
      executable: candidate.executable === true,
    });
  }
  return entries;
}

export function evalArtifactManifestEntries(
  artifacts: readonly EvalTrialArtifact[],
): EvalArtifactManifestEntry[] {
  const manifest = artifacts.find((artifact) => artifact.kind === 'manifest');
  return parseManifestFileList(manifest?.contentText ?? null);
}

function patchSummaryOf(artifacts: readonly EvalTrialArtifact[]): EvalArtifactPatchSummary {
  const patch = artifacts.find((artifact) => artifact.kind === 'patch') ?? null;
  if (patch === null) {
    return {
      present: false,
      sha256: null,
      lines: 0,
      addedLines: 0,
      removedLines: 0,
      truncated: false,
      text: null,
    };
  }
  const rawText = patch.contentText ?? '';
  const lines = rawText.length === 0 ? 0 : rawText.split('\n').length;
  let addedLines = 0;
  let removedLines = 0;
  for (const line of rawText.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) {
      continue;
    }
    if (line.startsWith('+')) {
      addedLines += 1;
    } else if (line.startsWith('-')) {
      removedLines += 1;
    }
  }
  const bounded =
    rawText.length > EVAL_MAX_DIAGNOSIS_PATCH_CHARS
      ? rawText.slice(0, EVAL_MAX_DIAGNOSIS_PATCH_CHARS)
      : rawText;
  return {
    present: true,
    sha256: patch.sha256,
    lines,
    addedLines,
    removedLines,
    truncated: patch.truncated || bounded.length < rawText.length,
    text: bounded,
  };
}

function manifestDiffOf(
  left: readonly EvalArtifactManifestEntry[],
  right: readonly EvalArtifactManifestEntry[],
): {
  added: EvalArtifactManifestEntry[];
  removed: EvalArtifactManifestEntry[];
  changed: EvalArtifactManifestChange[];
  unchangedCount: number;
  manifestEqual: boolean;
} {
  const leftByPath = new Map(left.map((entry) => [entry.path, entry] as const));
  const rightByPath = new Map(right.map((entry) => [entry.path, entry] as const));
  const added: EvalArtifactManifestEntry[] = [];
  const removed: EvalArtifactManifestEntry[] = [];
  const changed: EvalArtifactManifestChange[] = [];
  let unchangedCount = 0;
  for (const [path, entry] of leftByPath) {
    const other = rightByPath.get(path);
    if (other === undefined) {
      removed.push(entry);
      continue;
    }
    if (other.sha256 !== entry.sha256) {
      changed.push({ path, leftSha256: entry.sha256, rightSha256: other.sha256 });
      continue;
    }
    unchangedCount += 1;
  }
  for (const [path, entry] of rightByPath) {
    if (!leftByPath.has(path)) {
      added.push(entry);
    }
  }
  added.sort((leftEntry, rightEntry) => leftEntry.path.localeCompare(rightEntry.path));
  removed.sort((leftEntry, rightEntry) => leftEntry.path.localeCompare(rightEntry.path));
  changed.sort((leftEntry, rightEntry) => leftEntry.path.localeCompare(rightEntry.path));
  return {
    added,
    removed,
    changed,
    unchangedCount,
    manifestEqual: added.length === 0 && removed.length === 0 && changed.length === 0,
  };
}

export function compareEvalArtifacts(
  leftArtifacts: readonly EvalTrialArtifact[],
  rightArtifacts: readonly EvalTrialArtifact[],
): EvalArtifactDiff {
  const leftPatch = patchSummaryOf(leftArtifacts);
  const rightPatch = patchSummaryOf(rightArtifacts);
  return {
    manifest: manifestDiffOf(
      evalArtifactManifestEntries(leftArtifacts),
      evalArtifactManifestEntries(rightArtifacts),
    ),
    leftPatch,
    rightPatch,
    patchEqual: leftPatch.sha256 === rightPatch.sha256,
  };
}
